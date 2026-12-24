import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type AddressInfo, isIP } from "node:net";
import type { NetworkInterfaceInfo } from "node:os";
import { LOOPBACK_ADDRESS } from "@core/connection/addresses";
import {
  newestToolActivity,
  onToolActivity,
  onToolActivitySwitch,
  recentToolActivity,
  TOOL_ACTIVITY_KEPT,
  type ToolActivityEvent,
  toolActivityOn,
} from "@core/toolActivity/toolActivity";
import { TOOL_ACTIVITY_PORT } from "@shared/toolActivity";
import { clientCopyStyle } from "../host/clientCopyStyle";
import { type OwnerCheck, ownerCheck } from "../webView/tailnetOwner";
import {
  hostIsOurs,
  keylessAdmitted,
  onTailnet,
  peerIsOurs,
  tailnetInterfaceAddresses,
} from "../webView/webView";
import { livePage } from "./livePage";

/**
 * The live feed's listener (docs/tool-activity.md): GET-only routes under
 * `/live` on this computer's loopback and Tailscale addresses, open while the
 * feed's setting is on. Loopback reads it; a tailnet device reads it only
 * when Tailscale names it the captain's own and untagged, the web view's own
 * owner check. No CORS header is set, so another site's page cannot read an
 * answer, and nothing is cached.
 */

/** How many pages may follow the event stream at once; one more is answered 503. */
export const STREAMS_MAX = 50;
/** How often a quiet stream sends a comment, so a proxy between keeps it open. */
const BEAT_MS = 20_000;
/** How often the listener looks for a Tailscale address that came up after it opened. */
const TAILNET_LOOK_MS = 60_000;

export type ToolActivityFeedOptions = {
  port: number;
  /** Whether to listen on this computer's Tailscale addresses too. */
  tailnet: boolean;
  log?: (line: string) => void;
  check?: OwnerCheck;
  interfaces?: () => NodeJS.Dict<NetworkInterfaceInfo[]>;
};

export type ToolActivityFeed = {
  /** The addresses it listens on now, `host:port`; empty while the setting is off. */
  addresses(): string[];
  stop(): Promise<void>;
};

/** The port and reach the environment asks for, for a test's own app. */
export function toolActivityFeedPlace(env: NodeJS.ProcessEnv): { port: number; tailnet: boolean } {
  const asked = env.INFINITARY_TOOL_ACTIVITY_PORT?.trim();
  const port = asked && /^\d{1,5}$/.test(asked) ? Number(asked) : TOOL_ACTIVITY_PORT;
  return { port, tailnet: env.INFINITARY_TOOL_ACTIVITY_TAILNET?.trim() !== "0" };
}

function hostAndPort(address: string, port: number): string {
  return isIP(address) === 6 ? `[${address}]:${port}` : `${address}:${port}`;
}

/** Whether a peer may read the feed: loopback, or the captain's own untagged tailnet device. */
export async function feedAdmits(peer: string | undefined, check: OwnerCheck): Promise<boolean> {
  if (!peer || !peerIsOurs(peer)) return false;
  if (!onTailnet(peer)) return true;
  return keylessAdmitted(peer, check);
}

/**
 * Whether a request's `Origin` lets it in: none, as a person's address bar and
 * the page's own reads send, or the page's own address. A page of another
 * site that reaches this port carries its own origin.
 */
export function originAdmits(origin: string | undefined, host: string | undefined): boolean {
  return origin === undefined || (host !== undefined && origin === `http://${host}`);
}

const SAFE_HEADERS = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

export function startToolActivityFeed(options: ToolActivityFeedOptions): ToolActivityFeed {
  const log = options.log ?? ((line: string) => console.info(line));
  const check = options.check ?? ownerCheck();
  const interfaces = options.interfaces;
  const servers = new Map<string, Server>();
  const streams = new Set<ServerResponse>();
  let page: string | undefined;
  let port = options.port;
  let look: ReturnType<typeof setInterval> | undefined;
  // Each open and close waits for the one before, so turning the switch fast never leaves two listeners.
  let turning: Promise<void> = Promise.resolve();

  function plain(response: ServerResponse, code: number, body: string, extra = {}): void {
    response.writeHead(code, {
      ...SAFE_HEADERS,
      // i18n-exempt: a content type, not shown
      "content-type": "text/plain; charset=utf-8",
      ...extra,
    });
    response.end(body);
  }

  function json(request: IncomingMessage, response: ServerResponse, value: unknown): void {
    const body = JSON.stringify(value);
    response.writeHead(200, {
      ...SAFE_HEADERS,
      // i18n-exempt: a content type, not shown
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(body),
    });
    response.end(request.method === "HEAD" ? undefined : body);
  }

  function frame(name: string, data: unknown, id?: number): string {
    // i18n-exempt: a server-sent event's fields, read by the page's script
    return `${id === undefined ? "" : `id: ${id}\n`}event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  }

  function follow(request: IncomingMessage, response: ServerResponse): void {
    if (streams.size >= STREAMS_MAX) {
      // i18n-exempt: an HTTP body a tool gets, not the app's own window
      plain(response, 503, "Too many pages follow the feed now.", { "retry-after": "5" });
      return;
    }
    response.writeHead(200, {
      ...SAFE_HEADERS,
      // i18n-exempt: a content type, not shown
      "content-type": "text/event-stream; charset=utf-8",
      connection: "keep-alive",
    });
    if (request.method === "HEAD") return void response.end();
    streams.add(response);
    response.write("retry: 3000\n\n");
    response.write(frame("hello", { newest: newestToolActivity() }));
    for (const event of recentToolActivity(TOOL_ACTIVITY_KEPT))
      response.write(frame("call", event, event.seq));
    const beat = setInterval(() => response.write(": beat\n\n"), BEAT_MS);
    beat.unref?.();
    const done = () => {
      clearInterval(beat);
      streams.delete(response);
    };
    request.on("close", done);
    response.on("close", done);
  }

  async function serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const host = request.headers.host;
    // A page that rebinds a name of its own to this computer names that name (DNS rebinding).
    // i18n-exempt: an HTTP body a tool gets, not the app's own window
    if (!hostIsOurs(host)) return plain(response, 403, "Not this computer's name.");
    if (!(await feedAdmits(request.socket.remoteAddress, check)))
      // i18n-exempt: an HTTP body a tool gets, not the app's own window
      return plain(
        response,
        403,
        "Only this computer and your own devices on your tailnet read this feed.",
      );
    if (!originAdmits(request.headers.origin, host))
      // i18n-exempt: an HTTP body a tool gets, not the app's own window
      return plain(response, 403, "Another site's page cannot read this feed.");
    if (request.method !== "GET" && request.method !== "HEAD") {
      request.resume();
      // i18n-exempt: an HTTP body a tool gets, not the app's own window
      return plain(response, 405, "GET only.", { allow: "GET, HEAD" });
    }
    const url = new URL(request.url ?? "/", "http://tool-activity.invalid");
    switch (url.pathname) {
      case "/":
        response.writeHead(302, { ...SAFE_HEADERS, location: "/live" });
        return void response.end();
      case "/live":
      case "/live/": {
        page ??= livePage(clientCopyStyle(), { kept: TOOL_ACTIVITY_KEPT });
        response.writeHead(200, {
          ...SAFE_HEADERS,
          // i18n-exempt: a content type, not shown
          "content-type": "text/html; charset=utf-8",
          "content-length": Buffer.byteLength(page),
          "content-security-policy":
            "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; img-src 'self' data:; base-uri 'none'; form-action 'none'",
        });
        return void response.end(request.method === "HEAD" ? undefined : page);
      }
      case "/live/recent": {
        const number = (name: string): number | undefined => {
          const value = url.searchParams.get(name);
          return value !== null && /^\d{1,9}$/.test(value) ? Number(value) : undefined;
        };
        const limit = Math.min(number("limit") ?? TOOL_ACTIVITY_KEPT, TOOL_ACTIVITY_KEPT);
        return json(request, response, {
          newest: newestToolActivity(),
          kept: TOOL_ACTIVITY_KEPT,
          events: recentToolActivity(limit, number("since") ?? 0),
        });
      }
      case "/live/config":
        return json(request, response, {
          name: "Infinitary",
          kept: TOOL_ACTIVITY_KEPT,
          newest: newestToolActivity(),
        });
      case "/live/events":
        return follow(request, response);
      default:
        // i18n-exempt: an HTTP body a tool gets, not the app's own window
        return plain(response, 404, "Not found.");
    }
  }

  async function bind(address: string, at: number): Promise<number | undefined> {
    const server = createServer((request, response) => {
      void serve(request, response).catch(() => {
        if (!response.headersSent) plain(response, 500, "");
        else response.destroy();
      });
    });
    server.requestTimeout = 30_000;
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen({ host: address, port: at }, () => {
          server.off("error", reject);
          resolve();
        });
      });
    } catch (caught) {
      log(
        // i18n-exempt: a log line
        `[tool-activity] could not listen at ${hostAndPort(address, at)}: ${caught instanceof Error ? caught.message : String(caught)}`,
      );
      return undefined;
    }
    servers.set(address, server);
    return (server.address() as AddressInfo).port;
  }

  async function bindTailnet(): Promise<void> {
    if (!options.tailnet) return;
    for (const address of tailnetInterfaceAddresses(interfaces?.())) {
      if (!servers.has(address)) await bind(address, port);
    }
  }

  async function open(): Promise<void> {
    if (servers.size > 0) return;
    // Loopback binds first; a port 0 there names the port every Tailscale address shares,
    // and the switch turned on again opens at that same port, so a page left open finds it.
    const bound = await bind(LOOPBACK_ADDRESS, port);
    if (bound === undefined) return;
    port = bound;
    await bindTailnet();
    look = setInterval(() => void bindTailnet(), TAILNET_LOOK_MS);
    look.unref?.();
    // i18n-exempt: a log line
    log(`[tool-activity] listening at ${addresses().join(", ")}`);
  }

  async function close(): Promise<void> {
    if (look) clearInterval(look);
    look = undefined;
    for (const stream of streams) stream.end();
    streams.clear();
    const closing = [...servers.values()];
    servers.clear();
    await Promise.all(
      closing.map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
            server.closeAllConnections();
          }),
      ),
    );
  }

  function addresses(): string[] {
    return [...servers.entries()].map(([address, server]) =>
      hostAndPort(address, (server.address() as AddressInfo | null)?.port ?? port),
    );
  }

  function turn(on: boolean): Promise<void> {
    turning = turning.then(() => (on ? open() : close())).catch(() => {});
    return turning;
  }

  const stopSwitch = onToolActivitySwitch((on) => void turn(on));
  const stopEvents = onToolActivity((event: ToolActivityEvent) => {
    const data = frame("call", event, event.seq);
    for (const stream of streams) stream.write(data);
  });
  if (toolActivityOn()) void turn(true);

  return {
    addresses,
    stop: async () => {
      stopSwitch();
      stopEvents();
      await turn(false);
    },
  };
}
