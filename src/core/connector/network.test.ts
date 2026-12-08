import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Connector } from "./connector";
import { ConnectorNetwork } from "./network";

/**
 * docs/connector.md, "The private network": a real HTTP server on a loopback
 * port answers MCP's Streamable HTTP, signs a service in by OAuth with the
 * connect card as the approval, takes a key shown once, and forgets both when
 * the service is removed. Tailscale Serve itself is the person's own.
 */

let dir: string;
let raised: { id: string }[];
let connector: Connector;
let network: ConnectorNetwork;
let base: string;

function open(): Connector {
  return new Connector({
    dataDir: dir,
    host: { note: () => ({}) },
    raiseCard: (card) => raised.push(card),
    withdrawCard: () => {},
  });
}

async function listen(): Promise<void> {
  connector.store.setNetwork(true);
  network = new ConnectorNetwork(connector, { port: 0 });
  await network.apply();
  base = `http://127.0.0.1:${network.boundPort()}`;
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-network-"));
  raised = [];
  connector = open();
  await listen();
});
afterEach(async () => {
  await network.stop();
  rmSync(dir, { recursive: true, force: true });
});

const rpc = (id: number, method: string, params: unknown = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });

function post(path: string, body: string, headers: Record<string, string> = {}) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
    redirect: "manual",
  });
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

async function toolCount(token: string): Promise<number | string> {
  const answer = await post("/mcp", rpc(1, "tools/list"), bearer(token));
  if (answer.status !== 200) return `HTTP ${answer.status}`;
  const body = (await answer.json()) as {
    result?: { tools: unknown[] };
    error?: { message: string };
  };
  return body.result?.tools.length ?? body.error?.message ?? "none";
}

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

async function register(name: string): Promise<string> {
  const made = await post(
    "/register",
    JSON.stringify({ client_name: name, redirect_uris: ["https://client.example/callback"] }),
  );
  return ((await made.json()) as { client_id: string }).client_id;
}

function authorizeUrl(client: string, challenge: string, state = "s1"): string {
  const url = new URL(`${base}/authorize`);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: client,
    redirect_uri: "https://client.example/callback",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  }).toString();
  return url.toString();
}

async function signInPage(client: string, challenge: string): Promise<string> {
  const page = await (await fetch(authorizeUrl(client, challenge))).text();
  const id = /const id=("[^"]+")/.exec(page)?.[1];
  if (!id) throw new Error(`no waiting page: ${page.slice(0, 200)}`);
  return JSON.parse(id) as string;
}

async function waitFor(id: string): Promise<{ waiting?: boolean; redirect?: string }> {
  return (await (await fetch(`${base}/authorize/wait?id=${id}`)).json()) as {
    waiting?: boolean;
    redirect?: string;
  };
}

async function exchange(form: Record<string, string>) {
  return fetch(`${base}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  });
}

async function signIn(name: string) {
  const client = await register(name);
  const { verifier, challenge } = pkce();
  const id = await signInPage(client, challenge);
  const service = raised.at(-1)?.id.replace("card-connector-", "") ?? "";
  connector.allow(service);
  const done = await waitFor(id);
  const target = new URL(done.redirect ?? "https://none.invalid/");
  const token = await exchange({
    grant_type: "authorization_code",
    code: target.searchParams.get("code") ?? "",
    code_verifier: verifier,
    client_id: client,
    redirect_uri: "https://client.example/callback",
  });
  return {
    client,
    service,
    verifier,
    target,
    token,
    body: (await token.json()) as Record<string, string>,
  };
}

describe("the door", () => {
  it("answers an unauthenticated call 401, naming where its sign-in is described", async () => {
    const answer = await post("/mcp", rpc(1, "initialize"));
    expect(answer.status).toBe(401);
    expect(answer.headers.get("www-authenticate")).toContain(
      `resource_metadata="${base}/.well-known/oauth-protected-resource"`,
    );
  });

  it("refuses a host name that is not the person's own, and any other origin", async () => {
    const status = (headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        const asked = request(
          { host: "127.0.0.1", port: network.boundPort(), path: "/mcp", method: "POST", headers },
          (response) => resolve(response.statusCode ?? 0),
        );
        asked.on("error", reject);
        asked.end("{}");
      });
    expect(await status({ host: "evil.example" })).toBe(403);
    expect(await status({ host: "macbook.tail1234.ts.net", origin: "https://evil.example" })).toBe(
      403,
    );
    // A tailnet name with no origin passes the host check and reaches the sign-in check.
    expect(await status({ host: "macbook.tail1234.ts.net" })).toBe(401);
    expect(await status({ host: "100.101.102.103:443" })).toBe(401);
  });

  it("answers GET on /mcp 405: it keeps no event stream", async () => {
    const answer = await fetch(`${base}/mcp`);
    expect(answer.status).toBe(405);
    expect(answer.headers.get("allow")).toBe("POST");
  });
});

describe("a key shown once", () => {
  it("serves the tools to the key, keeping only its digest", async () => {
    const key = connector.makeKey("homelab");
    expect(await toolCount(key)).toBe(21);
    expect(await toolCount(`${key}x`)).toBe("HTTP 401");
    const kept = readFileSync(join(dir, "connector", "connector.json"), "utf8");
    expect(kept).not.toContain(key);
    expect(kept).toContain(createHash("sha256").update(key).digest("hex"));
  });

  it("still works after the app restarts, from the digest alone", async () => {
    const key = connector.makeKey("homelab");
    await network.stop();
    connector = open();
    await listen();
    expect(await toolCount(key)).toBe(21);
  });

  it("is refused for a paused service and for a removed one", async () => {
    const key = connector.makeKey("homelab");
    connector.pause("homelab", true);
    expect(await toolCount(key)).toContain("paused");
    connector.pause("homelab", false);
    connector.remove("homelab");
    expect(await toolCount(key)).toBe("HTTP 401");
  });
});

describe("signing in by OAuth", () => {
  it("describes itself, then gives a token only after the captain allows the card", async () => {
    const meta = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as {
      code_challenge_methods_supported: string[];
      registration_endpoint: string;
    };
    expect(meta.code_challenge_methods_supported).toEqual(["S256"]);
    expect(meta.registration_endpoint).toBe(`${base}/register`);

    const client = await register("Chat Assistant");
    const { verifier, challenge } = pkce();
    const id = await signInPage(client, challenge);
    expect(raised.map((card) => card.id)).toEqual(["card-connector-chat-assistant"]);
    expect(await waitFor(id)).toEqual({ waiting: true });

    connector.allow("chat-assistant");
    const done = await waitFor(id);
    const target = new URL(done.redirect ?? "");
    expect(target.origin + target.pathname).toBe("https://client.example/callback");
    expect(target.searchParams.get("state")).toBe("s1");

    const token = await exchange({
      grant_type: "authorization_code",
      code: target.searchParams.get("code") ?? "",
      code_verifier: verifier,
      client_id: client,
      redirect_uri: "https://client.example/callback",
    });
    const body = (await token.json()) as { access_token: string; refresh_token: string };
    expect(await toolCount(body.access_token)).toBe(21);
  });

  it("spends a code once and refuses a wrong verifier", async () => {
    const client = await register("Chat Assistant");
    const { challenge } = pkce();
    const id = await signInPage(client, challenge);
    connector.allow("chat-assistant");
    const code = new URL((await waitFor(id)).redirect ?? "").searchParams.get("code") ?? "";
    const form = {
      grant_type: "authorization_code",
      code,
      client_id: client,
      redirect_uri: "https://client.example/callback",
    };
    const wrong = await exchange({ ...form, code_verifier: pkce().verifier });
    expect(wrong.status).toBe(400);
    // The wrong try spent the code too: a guesser gets one try.
    const again = await exchange({ ...form, code_verifier: pkce().verifier });
    expect(((await again.json()) as { error: string }).error).toBe("invalid_grant");
  });

  it("renews with a refresh token that works once", async () => {
    const first = await signIn("Chat Assistant");
    const refresh = first.body.refresh_token ?? "";
    const renewed = await exchange({ grant_type: "refresh_token", refresh_token: refresh });
    const next = (await renewed.json()) as { access_token: string };
    expect(await toolCount(next.access_token)).toBe(21);
    const reused = await exchange({ grant_type: "refresh_token", refresh_token: refresh });
    expect(reused.status).toBe(400);
  });

  it("answers Not now with access_denied on the client's own address", async () => {
    const client = await register("Chat Assistant");
    const id = await signInPage(client, pkce().challenge);
    connector.decline("chat-assistant");
    const target = new URL((await waitFor(id)).redirect ?? "");
    expect(target.searchParams.get("error")).toBe("access_denied");
  });

  it("asks again for a client that only claims a connected program's name", async () => {
    await connector.handle("chatbot", rpc(1, "tools/list"));
    connector.allow("chatbot");
    const claim = await signIn("chatbot");
    expect(claim.service).toBe("chatbot-2");
    expect(raised.map((card) => card.id)).toContain("card-connector-chatbot-2");
    expect(connector.store.get("chatbot")?.credentials).toEqual([]);
  });

  it("does not redirect to an address the client never registered", async () => {
    const client = await register("Chat Assistant");
    const url = authorizeUrl(client, pkce().challenge).replace(
      encodeURIComponent("https://client.example/callback"),
      encodeURIComponent("https://evil.example/steal"),
    );
    const answer = await fetch(url, { redirect: "manual" });
    expect(answer.status).toBe(400);
    expect(answer.headers.get("location")).toBeNull();
  });

  it("refuses a plain-http redirect that is not on this computer", async () => {
    const made = await post(
      "/register",
      JSON.stringify({ client_name: "x", redirect_uris: ["http://client.example/cb"] }),
    );
    expect(made.status).toBe(400);
  });

  it("revokes every key and token when the service is removed", async () => {
    const first = await signIn("Chat Assistant");
    const key = connector.makeKey(first.service);
    expect(await toolCount(first.body.access_token ?? "")).toBe(21);
    expect(await toolCount(key)).toBe(21);
    connector.remove(first.service);
    expect(await toolCount(first.body.access_token ?? "")).toBe("HTTP 401");
    expect(await toolCount(key)).toBe("HTTP 401");
    const renewed = await exchange({
      grant_type: "refresh_token",
      refresh_token: first.body.refresh_token ?? "",
    });
    expect(renewed.status).toBe(400);
  });
});
