import {
  createHash,
  createHmac,
  constants as cryptoConstants,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import {
  createServer as createPlainServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { createServer as createTlsServer } from "node:https";
import { isIP } from "node:net";
import type { TLSSocket } from "node:tls";
import { escapeHtml } from "@shared/cardBodyMarkup";
import * as m from "@shared/i18n/messages.generated";
import { CONNECTOR_NAME } from "@shared/through";
import { createKeyIdentity } from "../devices/identity";
import { loopbackCaller } from "../placed/loopbackCaller";
import type { ShellGroup } from "../placed/shellGroups";
import type { Connector } from "./connector";

/**
 * The connector's door for services that are not on this computer
 * (docs/connector.md, "The private network"). It listens on a fixed port of
 * the loopback address only; the person's own Tailscale Serve carries the
 * tailnet to it, so Infinitary opens nothing to the network itself.
 * `/mcp` is MCP's Streamable HTTP, a service signs in with MCP's OAuth rules
 * (the connect card is the approval) or presents a key the captain made in
 * Settings and saw once, and every secret is kept as a digest.
 */

/** The loopback port the connector listens on; the person's Tailscale Serve points at it. */
export const CONNECTOR_PORT = 47680;

/** The name on the door's own certificate, which nothing reads: Serve skips the check. */
const DOOR_NAME = "infinitary-connector";

const BODY_LIMIT = 1024 * 1024;
const ACCESS_SECONDS = 3600;
const REFRESH_SECONDS = 30 * 24 * 3600;
const CODE_SECONDS = 60;
const SIGN_IN_SECONDS = 600;
const PENDING_SIGN_INS = 50;
/** How many services the network may have waiting on a connect card at once. */
const PENDING_SERVICES = 10;
const CLIENT_NAME_CHARS = 36;

export type ConnectorNetworkStatus = {
  on: boolean;
  port: number;
  listening: boolean;
  error?: string;
};

type SignIn = {
  /** Set by the captain's Allow on this sign-in's own card, never by another way the service became connected. */
  approved: boolean;
  client: string;
  redirect: string;
  challenge: string;
  state: string | undefined;
  service: string;
  expires: number;
};

type Code = {
  client: string;
  redirect: string;
  challenge: string;
  service: string;
  expires: number;
};

type ClientRegistration = { name: string; redirects: string[] };

class Refused extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly oauth?: string,
  ) {
    super(message);
  }
}

const base64url = (bytes: Buffer): string => bytes.toString("base64url");

/** A browser reaching this door by another site's name is a rebinding attempt; the person's own names are not. */
function allowedHost(header: string | undefined): boolean {
  if (!header) return false;
  const host = header.startsWith("[")
    ? header.slice(1, header.indexOf("]"))
    : (header.split(":")[0] ?? "");
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return true;
  if (host.endsWith(".ts.net")) return true;
  const family = isIP(host);
  if (family === 4) {
    const [a, b] = host.split(".").map(Number);
    return a === 100 && b !== undefined && b >= 64 && b <= 127;
  }
  if (family === 6) return host.toLowerCase().startsWith("fd7a:115c:a1e0:");
  // A MagicDNS short name, such as `macbook`, has no dot; a site an attacker owns does.
  return !host.includes(".");
}

function loopbackHttp(url: URL): boolean {
  return (
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]")
  );
}

function serviceNameOf(clientName: string): string {
  const cleaned = clientName
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, CLIENT_NAME_CHARS)
    .replace(/-+$/, "");
  const name = cleaned || "oauth-client";
  return CONNECTOR_NAME.test(name) ? name : "oauth-client";
}

function same(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export class ConnectorNetwork {
  private server: Server | undefined;
  private error: string | undefined;
  private readonly signIns = new Map<string, SignIn>();
  private readonly codes = new Map<string, Code>();
  /** A client's service while its sign-in is open, so a retry asks on the same card. */
  private readonly serviceOfClient = new Map<string, string>();
  private readonly port: number;
  private readonly now: () => number;
  private readonly commandOn: () => boolean;
  private readonly tls: boolean;
  private readonly appPid: number;
  private readonly crewShell: ((group: number) => ShellGroup | undefined) | undefined;

  constructor(
    private readonly connector: Connector,
    options: {
      port?: number;
      now?: () => number;
      /** The `infinitary-axi` switch: off, the network door refuses every request as the command does. */
      commandOn?: () => boolean;
      /** A test serves plain HTTP so its client needs no certificate; the app always serves TLS. */
      plain?: boolean;
      appPid?: number;
      crewShell?: (group: number) => ShellGroup | undefined;
    } = {},
  ) {
    this.port = options.port ?? CONNECTOR_PORT;
    this.now = options.now ?? Date.now;
    this.commandOn = options.commandOn ?? (() => true);
    this.tls = options.plain !== true;
    this.appPid = options.appPid ?? process.pid;
    this.crewShell = options.crewShell;
    connector.onAllowed((service) => this.allowed(service));
  }

  status(): ConnectorNetworkStatus {
    return {
      on: this.connector.store.networkOn(),
      port: this.port,
      listening: this.server?.listening === true,
      ...(this.error ? { error: this.error } : {}),
    };
  }

  /** The port actually bound, which is the fixed one except in a test that asks for any. */
  boundPort(): number | undefined {
    const address = this.server?.address();
    return typeof address === "object" && address ? address.port : undefined;
  }

  /** Listens or stops to match the switch in Settings. */
  async apply(): Promise<void> {
    const want = this.connector.store.networkOn();
    if (want && !this.server) await this.start();
    else if (!want && this.server) await this.stop();
  }

  private async start(): Promise<void> {
    const handle = (request: IncomingMessage, response: ServerResponse): void => {
      void this.serve(request, response);
    };
    // TLS 1.3 only, as the local door: Serve fronts it as https+insecure, which skips the
    // certificate check, so a key made new each run is enough and nothing is written.
    const identity = this.tls ? createKeyIdentity(DOOR_NAME) : undefined;
    const server = identity
      ? createTlsServer(
          {
            key: identity.key,
            cert: identity.cert,
            minVersion: "TLSv1.3",
            secureOptions: cryptoConstants.SSL_OP_NO_TICKET,
          },
          handle,
        )
      : createPlainServer(handle);
    this.error = undefined;
    await new Promise<void>((resolve) => {
      server.once("error", (error: NodeJS.ErrnoException) => {
        this.error = error.code ?? error.message;
        resolve();
      });
      server.listen(this.port, "127.0.0.1", () => resolve());
    });
    if (server.listening) {
      server.unref();
      this.server = server;
    }
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // --- requests -------------------------------------------------------

  private async serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const host = request.headers.host;
      // i18n-exempt: answered to the connected program in English
      if (!allowedHost(host)) throw new Refused(403, "This host name is not allowed");
      if (!this.commandOn())
        // i18n-exempt: answered to the connected program in English
        throw new Refused(503, "infinitary-axi is off in Settings, Integrations");
      if (await this.crewCalled(request))
        // i18n-exempt: answered to the connected program in English
        throw new Refused(403, "A program Infinitary started may not use the connector");
      const origin = request.headers.origin;
      if (origin) {
        let originHost: string;
        try {
          originHost = new URL(origin).host;
        } catch {
          // i18n-exempt: answered to the connected program in English
          throw new Refused(403, "This origin is not allowed");
        }
        // i18n-exempt: answered to the connected program in English
        if (!allowedHost(originHost)) throw new Refused(403, "This origin is not allowed");
      }
      const forwarded = String(request.headers["x-forwarded-proto"] ?? "")
        .split(",")[0]
        ?.trim();
      const secure = (request.socket as TLSSocket).encrypted === true;
      const proto = forwarded === "https" || secure ? "https" : "http";
      const base = `${proto}://${host}`;
      const url = new URL(request.url ?? "/", base);
      this.prune();
      switch (url.pathname) {
        case "/mcp":
          return await this.mcp(request, response, base);
        case "/.well-known/oauth-protected-resource":
        case "/.well-known/oauth-protected-resource/mcp":
          json(response, 200, {
            resource: `${base}/mcp`,
            authorization_servers: [base],
            bearer_methods_supported: ["header"],
          });
          return;
        case "/.well-known/oauth-authorization-server":
          json(response, 200, {
            issuer: base,
            authorization_endpoint: `${base}/authorize`,
            token_endpoint: `${base}/token`,
            registration_endpoint: `${base}/register`,
            response_types_supported: ["code"],
            grant_types_supported: ["authorization_code", "refresh_token"],
            code_challenge_methods_supported: ["S256"],
            token_endpoint_auth_methods_supported: ["none"],
          });
          return;
        case "/register":
          return await this.register(request, response);
        case "/authorize":
          this.authorize(url, response);
          return;
        case "/authorize/wait":
          this.wait(url, response);
          return;
        case "/token":
          return await this.token(request, response);
        default:
          // i18n-exempt: answered to the connected program in English
          throw new Refused(404, "Not found");
      }
    } catch (error) {
      if (error instanceof Refused) {
        if (error.oauth)
          json(response, error.status, { error: error.oauth, error_description: error.message });
        else json(response, error.status, { error: error.message });
      } else {
        // i18n-exempt: answered to the connected program in English
        json(response, 500, { error: "Something went wrong" });
      }
    }
  }

  /**
   * Whether a program this app started, or one left in a crewmate's shell group,
   * holds the connection: the crew never uses the connector, as it never uses
   * `infinitary-axi` (`CommandDoor.crewRefusal`). Tailscale's proxy runs as root,
   * which the system will not list, so a caller it cannot read passes.
   */
  private async crewCalled(request: IncomingMessage): Promise<boolean> {
    const { remotePort, localPort } = request.socket;
    const reading = await loopbackCaller(
      { clientPort: Number(remotePort), serverPort: Number(localPort) },
      { appPid: this.appPid, ...(this.crewShell ? { shells: this.crewShell } : {}) },
    ).catch(() => undefined);
    return reading?.status === "checked" && reading.crew;
  }

  private async mcp(
    request: IncomingMessage,
    response: ServerResponse,
    base: string,
  ): Promise<void> {
    if (request.method !== "POST") {
      // i18n-exempt: answered to the connected program in English
      response.setHeader("Allow", "POST");
      // i18n-exempt: answered to the connected program in English
      throw new Refused(405, "This connector answers POST only");
    }
    const bearer = /^Bearer\s+(\S+)$/i.exec(String(request.headers.authorization ?? ""))?.[1];
    const who = bearer ? this.connector.store.serviceFor(bearer, ["key", "access"]) : undefined;
    if (!who) {
      response.setHeader(
        "WWW-Authenticate",
        // i18n-exempt: answered to the connected program in English
        `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`,
      );
      // i18n-exempt: answered to the connected program in English
      throw new Refused(401, "Sign in or present a key");
    }
    const raw = await readBody(request);
    if (raw.trimStart().startsWith("["))
      // i18n-exempt: answered to the connected program in English
      throw new Refused(400, "Send one JSON-RPC message in each request");
    const line = await this.connector.handle(who.service, raw);
    if (line === "") {
      response.writeHead(202).end();
      return;
    }
    response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    response.end(line);
  }

  private async register(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // i18n-exempt: answered to the connected program in English
    if (request.method !== "POST") throw new Refused(405, "POST only");
    const body = parseObject(await readBody(request));
    const redirects = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
    const checked: string[] = [];
    for (const one of redirects.slice(0, 5)) {
      let url: URL;
      try {
        url = new URL(String(one));
      } catch {
        // i18n-exempt: answered to the connected program in English
        throw new Refused(400, "A redirect address is not an address", "invalid_redirect_uri");
      }
      if ((url.protocol !== "https:" && !loopbackHttp(url)) || String(one).length > 500)
        throw new Refused(
          400,
          // i18n-exempt: answered to the connected program in English
          "A redirect address must be https or a loopback address",
          "invalid_redirect_uri",
        );
      checked.push(String(one));
    }
    if (checked.length === 0)
      // i18n-exempt: answered to the connected program in English
      throw new Refused(400, "Name at least one redirect address", "invalid_redirect_uri");
    const name = String(body.client_name ?? "").slice(0, 80);
    const client: ClientRegistration = { name, redirects: checked };
    const payload = base64url(Buffer.from(JSON.stringify(client)));
    const clientId = `${payload}.${this.sign(payload)}`;
    json(response, 201, {
      client_id: clientId,
      client_name: name,
      redirect_uris: checked,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    });
  }

  private sign(payload: string): string {
    return base64url(
      createHmac("sha256", this.connector.store.signingSecret()).update(payload).digest(),
    );
  }

  /** The registration a client id carries, when this connector signed it. */
  private clientOf(clientId: string): ClientRegistration | undefined {
    const [payload, signature] = clientId.split(".");
    if (!payload || !signature || !same(signature, this.sign(payload))) return undefined;
    try {
      const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
        name?: unknown;
        redirects?: unknown;
      };
      if (typeof value.name !== "string" || !Array.isArray(value.redirects)) return undefined;
      return { name: value.name, redirects: value.redirects.map(String) };
    } catch {
      return undefined;
    }
  }

  /** The service name a client signs in as: its own, unless another connected program already holds it. */
  private serviceFor(clientId: string, client: ClientRegistration): string {
    const open = this.serviceOfClient.get(clientId);
    if (open && this.connector.store.get(open)) return open;
    const base = serviceNameOf(client.name);
    for (let n = 1; ; n += 1) {
      const name = n === 1 ? base : `${base.slice(0, CLIENT_NAME_CHARS - 4)}-${n}`;
      const found = this.connector.store.get(name);
      if (!found || found.clients.includes(clientId)) return name;
    }
  }

  private authorize(url: URL, response: ServerResponse): void {
    const query = url.searchParams;
    const clientId = query.get("client_id") ?? "";
    const client = this.clientOf(clientId);
    // i18n-exempt: answered to the connected program in English
    if (!client) throw new Refused(400, "Register the client first", "invalid_client");
    const redirect = query.get("redirect_uri") ?? "";
    // An unregistered redirect is never redirected to: the browser stays here.
    if (!client.redirects.includes(redirect))
      // i18n-exempt: answered to the connected program in English
      throw new Refused(400, "That redirect address was not registered", "invalid_request");
    const state = query.get("state") ?? undefined;
    const back = (params: Record<string, string>): void => {
      const target = new URL(redirect);
      for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
      if (state !== undefined) target.searchParams.set("state", state);
      response.writeHead(302, { location: target.toString(), "cache-control": "no-store" }).end();
    };
    const challenge = query.get("code_challenge") ?? "";
    if (
      query.get("response_type") !== "code" ||
      query.get("code_challenge_method") !== "S256" ||
      !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)
    ) {
      back({ error: "invalid_request" });
      return;
    }
    if (this.signIns.size >= PENDING_SIGN_INS) {
      back({ error: "temporarily_unavailable" });
      return;
    }
    const service = this.serviceFor(clientId, client);
    if (!this.connector.store.get(service) && this.pendingServices() >= PENDING_SERVICES) {
      back({ error: "temporarily_unavailable" });
      return;
    }
    const answered = this.connector.beginSignIn(service);
    const known = this.connector.store.get(service)?.clients.includes(clientId) === true;
    if (answered === "refused") {
      back({ error: "access_denied" });
      return;
    }
    if (answered === "connected" && known) {
      back({ code: this.mintCode({ client: clientId, redirect, challenge, service }) });
      return;
    }
    const id = base64url(randomBytes(24));
    this.serviceOfClient.set(clientId, service);
    this.signIns.set(id, {
      approved: false,
      client: clientId,
      redirect,
      challenge,
      state,
      service,
      expires: this.now() + SIGN_IN_SECONDS * 1000,
    });
    response.writeHead(200, {
      // i18n-exempt: answered to the connected program in English
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    });
    response.end(waitingPage(service, id));
  }

  /** Polled by the waiting page: where to go once the captain answered the connect card. */
  private wait(url: URL, response: ServerResponse): void {
    const id = url.searchParams.get("id") ?? "";
    const signIn = this.signIns.get(id);
    if (!signIn) throw new Refused(404, "This sign-in has ended");
    const found = this.connector.store.get(signIn.service);
    const target = new URL(signIn.redirect);
    const go = (params: Record<string, string>): void => {
      this.endSignIn(id);
      for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
      if (signIn.state !== undefined) target.searchParams.set("state", signIn.state);
      json(response, 200, { redirect: target.toString() });
    };
    if (!found || found.state === "refused") {
      go({ error: "access_denied" });
      return;
    }
    // Only the Allow on this sign-in's own card answers it: a service another way connected
    // (a key made in Settings) leaves the client waiting on its card.
    if (!signIn.approved) {
      json(response, 200, { waiting: true });
      return;
    }
    this.connector.store.approveClient(signIn.service, signIn.client);
    go({
      code: this.mintCode({
        client: signIn.client,
        redirect: signIn.redirect,
        challenge: signIn.challenge,
        service: signIn.service,
      }),
    });
  }

  /** The captain's Allow on a service's card approves the sign-ins that card asked about. */
  private allowed(service: string): void {
    for (const signIn of this.signIns.values())
      if (signIn.service === service) signIn.approved = true;
  }

  private pendingServices(): number {
    const { store } = this.connector;
    return store.names().filter((name) => {
      const one = store.get(name);
      return one?.viaNetwork === true && one.state === "pending";
    }).length;
  }

  private endSignIn(id: string): void {
    const signIn = this.signIns.get(id);
    if (!signIn) return;
    this.signIns.delete(id);
    const stillOpen = [...this.signIns.values()].some((one) => one.client === signIn.client);
    if (!stillOpen) this.serviceOfClient.delete(signIn.client);
  }

  private mintCode(about: Omit<Code, "expires">): string {
    const code = base64url(randomBytes(32));
    this.codes.set(code, { ...about, expires: this.now() + CODE_SECONDS * 1000 });
    return code;
  }

  private async token(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // i18n-exempt: answered to the connected program in English
    if (request.method !== "POST") throw new Refused(405, "POST only");
    const raw = await readBody(request);
    const form = request.headers["content-type"]?.includes("json")
      ? Object.fromEntries(Object.entries(parseObject(raw)).map(([k, v]) => [k, String(v)]))
      : Object.fromEntries(new URLSearchParams(raw));
    const store = this.connector.store;
    let service: string;
    if (form.grant_type === "authorization_code") {
      const code = this.codes.get(form.code ?? "");
      // A code works once, whatever the request that spends it says.
      if (code) this.codes.delete(form.code as string);
      if (!code || code.expires <= this.now())
        // i18n-exempt: answered to the connected program in English
        throw new Refused(400, "That code is not valid", "invalid_grant");
      const verifier = form.code_verifier ?? "";
      const proof = base64url(createHash("sha256").update(verifier).digest());
      if (
        form.client_id !== code.client ||
        form.redirect_uri !== code.redirect ||
        !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
        !same(proof, code.challenge)
      )
        // i18n-exempt: answered to the connected program in English
        throw new Refused(400, "That code is not valid", "invalid_grant");
      service = code.service;
    } else if (form.grant_type === "refresh_token") {
      const held = store.serviceFor(form.refresh_token ?? "", ["refresh"]);
      // i18n-exempt: answered to the connected program in English
      if (!held) throw new Refused(400, "That refresh token is not valid", "invalid_grant");
      store.spend(held.service, form.refresh_token as string);
      service = held.service;
    } else {
      // i18n-exempt: answered to the connected program in English
      throw new Refused(400, "Use authorization_code or refresh_token", "unsupported_grant_type");
    }
    // i18n-exempt: answered to the connected program in English
    if (!store.get(service)) throw new Refused(400, "That service was removed", "invalid_grant");
    const access = `inf_${base64url(randomBytes(32))}`;
    const refresh = `infr_${base64url(randomBytes(32))}`;
    const at = this.now();
    store.addToken(service, "access", access, at + ACCESS_SECONDS * 1000);
    store.addToken(service, "refresh", refresh, at + REFRESH_SECONDS * 1000);
    response.setHeader("cache-control", "no-store");
    json(response, 200, {
      access_token: access,
      // i18n-exempt: answered to the connected program in English
      token_type: "Bearer",
      expires_in: ACCESS_SECONDS,
      refresh_token: refresh,
    });
  }

  private prune(): void {
    const at = this.now();
    for (const [id, one] of this.signIns) if (one.expires <= at) this.endSignIn(id);
    for (const [id, one] of this.codes) if (one.expires <= at) this.codes.delete(id);
  }
}

function json(response: ServerResponse, status: number, body: unknown): void {
  if (response.headersSent) return;
  response.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

function parseObject(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === "object" && !Array.isArray(value))
      return value as Record<string, unknown>;
  } catch {
    // answered below
  }
  // i18n-exempt: answered to the connected program in English
  throw new Refused(400, "Send a JSON object", "invalid_request");
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    // i18n-exempt: answered to the connected program in English
    if (size > BODY_LIMIT) throw new Refused(413, "A request over 1 MiB is not taken");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function waitingPage(service: string, id: string): string {
  return `<!doctype html><meta charset="utf-8"><title>${escapeHtml(m.settingsConnectorCardTitle({ service }))}</title><body style="font:16px system-ui;margin:3em auto;max-width:32em"><p>${escapeHtml(m.settingsConnectorSignInWaiting({ service }))}</p><script>
const id=${JSON.stringify(id)};
async function poll(){try{const r=await fetch('/authorize/wait?id='+encodeURIComponent(id));if(r.status===200){const v=await r.json();if(v.redirect){location.assign(v.redirect);return}}else if(r.status===404){document.body.textContent=${JSON.stringify(m.settingsConnectorSignInEnded())};return}}catch(e){}setTimeout(poll,1500)}
poll();
</script>`;
}
