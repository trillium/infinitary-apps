import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { type AddressInfo, BlockList, isIP } from "node:net";
import { type NetworkInterfaceInfo, networkInterfaces } from "node:os";
import { dirname, extname, join, normalize, sep } from "node:path";
import type { Duplex } from "node:stream";
import type { BrowserViewer } from "@core/browser/browserViews";
import { LOOPBACK_ADDRESS, listenAddresses } from "@core/connection/addresses";
import {
  CORE_INVOKE_CHANNELS,
  type CoreInvokeChannel,
  invokeContract,
  PROGRAM_ONLY_CHANNELS,
  type PushChannel,
} from "@shared/ipc";
import {
  LOG_CONVERSATION_PATH,
  LOG_HOST_PATH,
  LOG_PAGE_PATH,
  LOG_PASS_PATH,
  type LogConversationAnswer,
  type LogHostAnswer,
  type LogPassAnswer,
} from "@shared/logLinks";
import { phoneCodeModules } from "@shared/phoneCode";
import { isPageScreenId } from "@shared/screens";
import {
  redactLogText,
  WEB_VIEW_KEY_HEADER,
  WEB_VIEW_LINK_PATH,
  WEB_VIEW_LOG_TEXT_MAX,
  WEB_VIEW_LOGS_PATH,
  WEB_VIEW_SOCKET_PATH,
  WEB_VIEW_TOKEN_KEY,
  type WebViewLogEntry,
  type WebViewReach,
  type WebViewReplyFrame,
  webViewRequestFrame,
} from "@shared/webView";
import { type RawData, WebSocket, WebSocketServer } from "ws";
import { terminalCode } from "../linkCommand";

/**
 * The web view (docs/web-view.md): this Mac serves the window's own page over
 * HTTP and answers its requests over one WebSocket, so a browser on this
 * computer, or on another device on the same private network, draws
 * Infinitary with this Mac doing the work.
 *
 * It sits on the same seam the desktop window does: `dispatch` in (the
 * shell's, which validates every request against the contract) and the
 * window's pushes out. It names no channel of the core.
 *
 * Who gets in: it listens on loopback unless the run names this Mac's
 * Tailscale address (`tailnetAddress`, then `listenAddresses`), it answers
 * only a peer on loopback or the tailnet, and every
 * socket must open with the run's token, a hello in its first ten seconds,
 * from a page of its own Origin, or, from a tailnet device the owner check
 * admits, with no token at all (`keylessAdmitted`). The page itself is the same public bundle
 * the app ships; nothing it shows comes from it. A page watches (reads
 * alone) unless the run asks for the captain's full reach.
 */

const HELLO_MS = 10_000;
const MAX_CLIENTS = 8;
const MAX_FRAME_BYTES = 8 * 1024 * 1024;
/**
 * The most that may wait in pushes for one page, as for a device on the home's
 * connection (`maxBufferedBytes`). A page that stopped reading, in a computer
 * gone to sleep or a tab the browser froze, stays connected until its network
 * gives up, and every push meanwhile waits in this process: each short frame
 * keeps a whole 64 KiB allocation shared with other views' frames, so what
 * waits weighs several times its own length. Answers are not counted: a page
 * asks for each, and the pictures sent with one message can pass this alone.
 */
const MAX_WAITING_BYTES = 32 * 1024 * 1024;
/** The lines the host keeps, across every page, for the read endpoint. */
const KEPT_LOG_LINES = 500;
/** What one page may report: this many lines in each window, then a count of the rest. */
const LOG_BUDGET = 60;
const LOG_WINDOW_MS = 10_000;
/** How long the read endpoint waits for pages to answer a refresh. */
const LOG_REFRESH_MS = 700;
const DEFAULT_LOG_READ = 100;

// i18n-exempt: content types, not shown
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".map": "application/json",
};

/**
 * The addresses Tailscale gives a device: its shared IPv4 range and its own
 * IPv6 prefix. The home and office ranges, link-local and every public
 * address are outside it.
 */
const TAILNET = new BlockList();
TAILNET.addSubnet("100.64.0.0", 10, "ipv4");
TAILNET.addSubnet("fd7a:115c:a1e0::", 48, "ipv6");

const LOOPBACK = new BlockList();
LOOPBACK.addSubnet("127.0.0.0", 8, "ipv4");
LOOPBACK.addAddress("::1", "ipv6");

/** What a request that only this computer's own window can answer is told. */
const NOT_IN_A_BROWSER =
  // i18n-exempt: an answer's error on the wire, logged by the page
  "This is not available in the web view. Use Infinitary on the computer that serves it.";

// i18n-exempt: an HTTP body a tool gets, not the app's own window
const LOG_KEY_NEEDED = "A log link's key is needed.";

/** What a change asked of a page that only watches is told. */
const WATCH_ONLY =
  // i18n-exempt: an answer's error on the wire, logged by the page
  "This web view only watches. Start Infinitary with INFINITARY_WEB_VIEW_REACH=full to act from it.";

export type WebViewClient = {
  /** Sends one push to this page alone. */
  push(channel: PushChannel, payload: unknown): void;
};

/** A request only the desktop window answers, answered here for a page. */
export type WebViewLocalAnswer = (
  args: unknown[],
  client: WebViewClient,
) => unknown | Promise<unknown>;

/**
 * What the log page reads (docs/web-view.md, "The log page"). The door asks
 * `open` first and answers every refusal alike, so no reader sees a request
 * a key did not open.
 */
export type WebViewLogPage = {
  /** The link a presented key opens, noting that it read now; null for any other key. */
  open: (key: string) => { id: string } | null;
  /** Swaps a one-time pass for the link its device keeps; null for any other pass (`LogPasses`). */
  swap: (pass: string) => LogPassAnswer | null;
  /** The conversation's newest entries, or older ones before a cursor; null while its gate is closed. */
  conversation: (query: {
    before?: string;
    limit?: number;
  }) => Promise<LogConversationAnswer | null>;
  host: (query: { lines?: number; timing: boolean; token: string }) => Promise<LogHostAnswer>;
};

export type WebViewOptions = {
  /** Serves `/log` and its two reads, for the one who holds a log link. Without it they are not served. */
  logPage?: WebViewLogPage;
  /** The shell's dispatch: validates the request against the contract and answers it. */
  dispatch: (
    channel: CoreInvokeChannel,
    args: unknown[],
    viewer: BrowserViewer,
  ) => Promise<unknown>;
  /** Hears every push the desktop window hears; returns how to stop. */
  onPush: (listener: (channel: PushChannel, payload: unknown) => void) => () => void;
  /** Requests that are the window's own, which a page answers with what a browser can honestly say. */
  local: Partial<Record<string, WebViewLocalAnswer>>;
  /** The local answers that change this Mac (a saved setting), refused to a page that watches. */
  localChanges?: ReadonlySet<string>;
  /** The built renderer folder (the folder holding `index.html`). */
  rendererDir: string;
  /**
   * Names the setting: `1`, `true` or `loopback` for loopback, `tailnet` for
   * loopback and every Tailscale address this Mac has now, or one Tailscale
   * address of this Mac's.
   */
  setting: string;
  /** This Mac's network interfaces; a test names its own. */
  interfaces?: NodeJS.Dict<NetworkInterfaceInfo[]>;
  /** `watch` (the default) answers read requests alone; `full` answers the captain's every request. */
  reach?: WebViewReach;
  /**
   * Where the run writes the key that asks for the link once, as the header
   * line `curl -H @<file>` sends; readable by this account alone, removed on
   * close. Without it the link is never served.
   */
  linkKeyFile?: string;
  port: number;
  /** A test hands its own token; a run makes a fresh one. */
  token?: string;
  /**
   * Whether a tailnet device may open a page with no key. Asked only for a
   * tailnet peer that sends a hello with no token; loopback never reaches it.
   * Without it, no keyless page is let in.
   */
  keylessPeer?: (address: string) => Promise<boolean>;
  /**
   * The computer a page's address belongs to, named for its screen (docs/screens.md, "Reading
   * the screens"); undefined for loopback, which is the computer serving the page, and for an
   * address nothing names. A reject is the same as undefined.
   */
  pageComputer?: (address: string) => Promise<string | undefined>;
  /**
   * The crew and account use read `GET /usage.json` answers (docs/usage-now.md);
   * it throws while its Settings switch is off. Without it the route is not served.
   */
  usage?: () => Promise<unknown>;
  log?: (line: string) => void;
};

/** One line a page reported, as the host keeps and serves it. */
export type ClientLogLine = {
  /** When the host heard it, in milliseconds since 1970. */
  at: number;
  /** The page's own address on the network. */
  client: string;
  /** The page's id, new on each load. */
  page: string;
  level: WebViewLogEntry["level"];
  text: string;
};

export type WebView = {
  /** The lines pages reported, oldest first; the newest `limit` of them. */
  clientLogs(limit?: number): ClientLogLine[];
  /** Where it listens, as a URL names it: `host:port`, an IPv6 address in brackets. */
  addresses: string[];
  /** The addresses a person opens, token included. Never logged: asked once at `WEB_VIEW_LINK_PATH`. */
  links: string[];
  /** The link a phone opens as a code: the first tailnet address's, IPv4 before IPv6; null while none listens there. */
  phoneLink: string | null;
  /** Drops every page let in with no key, the pending ones included, as the Settings switch going off does. */
  dropKeyless(): void;
  token: string;
  reach: WebViewReach;
  /**
   * The page a window command names by its `page-` id, else the one the person
   * used last (`window run --on browser`); undefined while no such page is connected.
   */
  activePage(screen?: string): { page: WebViewRunPage; reach: WebViewReach } | undefined;
  close(): Promise<void>;
};

/** One connected page as a window ask reaches it: a send to that page alone. */
export type WebViewRunPage = {
  isDestroyed(): boolean;
  send(channel: string, payload: unknown): void;
};

/** Where the crew and account use read is served (docs/usage-now.md). */
export const USAGE_JSON_PATH = "/usage.json";

/** The setting word that listens on every Tailscale address this Mac has. */
export const WEB_VIEW_TAILNET_WORD = "tailnet";

/** Whether a setting asks for every Tailscale address of this Mac's, not one. */
export function webViewAsksAllTailnet(setting: string): boolean {
  return setting.trim().toLowerCase() === WEB_VIEW_TAILNET_WORD;
}

/** The address a setting names, or an error saying why not. `undefined` is loopback. */
export function webViewAddress(setting: string): string | undefined {
  const word = setting.trim().toLowerCase();
  if (word === "" || word === "1" || word === "true" || word === "on" || word === "loopback")
    return undefined;
  if (word === WEB_VIEW_TAILNET_WORD) return undefined;
  return setting.trim();
}

/**
 * Every Tailscale address this Mac's interfaces carry, IPv4 first: the ones
 * a name on the tailnet resolves to, so a page opened by its short name finds
 * a listener whichever family the browser tries.
 */
export function tailnetInterfaceAddresses(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): string[] {
  const found = new Set<string>();
  for (const entry of Object.values(interfaces).flat()) {
    if (entry && !entry.internal && onTailnet(entry.address))
      found.add(entry.address.toLowerCase());
  }
  return [...found].sort((a, b) => Number(isIP(a) === 6) - Number(isIP(b) === 6));
}

/**
 * Whether an address is one Tailscale gives a device. The only address
 * besides loopback the web view listens on or answers a peer from.
 */
export function onTailnet(address: string): boolean {
  const plain = plainAddress(address);
  const family = isIP(plain);
  return family !== 0 && TAILNET.check(plain, family === 4 ? "ipv4" : "ipv6");
}

/** An address as a peer's socket names it, lower-cased, with an IPv4-mapped IPv6 form read as plain IPv4. */
function plainAddress(address: string): string {
  return address.toLowerCase().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");
}

/**
 * Whether a keyless hello from a peer is let in: only from a tailnet address
 * the check admits, never loopback, and a check that throws is a no. The
 * decision the socket takes, as a function of the address and the check, so
 * each refusal can be tested without a tailnet.
 */
export async function keylessAdmitted(
  address: string,
  check: (plain: string) => Promise<boolean>,
): Promise<boolean> {
  if (!onTailnet(address)) return false;
  try {
    return (await check(plainAddress(address))) === true;
  } catch {
    return false;
  }
}

/** Whether a peer's address is loopback or on the tailnet: the only peers the web view answers. */
export function peerIsOurs(address: string | undefined): boolean {
  if (!address) return false;
  const plain = plainAddress(address);
  const family = isIP(plain);
  if (family === 0) return false;
  return LOOPBACK.check(plain, family === 4 ? "ipv4" : "ipv6") || onTailnet(plain);
}

/** Whether a peer's address is this Mac's loopback. */
function peerIsLoopback(address: string | undefined): boolean {
  const plain = plainAddress(address ?? "");
  const family = isIP(plain);
  return family !== 0 && LOOPBACK.check(plain, family === 4 ? "ipv4" : "ipv6");
}

/**
 * The address a setting names when it is this Mac's Tailscale address, or
 * an error naming what passes. Loopback (`undefined`) always passes; a home
 * or office address, a LAN or public one, or a wildcard never does.
 */
export function tailnetAddress(chosen: string | undefined): string | undefined {
  if (chosen === undefined || peerIsLoopback(chosen)) return undefined;
  if (onTailnet(chosen)) return chosen;
  throw new Error(
    `${chosen} is not a Tailscale address. The web view listens on loopback, or on loopback and this Mac's Tailscale address (100.64.0.0/10 or fd7a:115c:a1e0::/48).`,
  );
}

/** What a reach setting asks: `full` alone gives the captain's reach; anything else watches. */
export function webViewReach(setting: string | undefined): WebViewReach {
  return setting?.trim().toLowerCase() === "full" ? "full" : "watch";
}

/** Whether a page of this reach may ask a core channel: a watching page reads alone. */
export function reachAllows(reach: WebViewReach, channel: CoreInvokeChannel): boolean {
  return (
    reach === "full" ||
    channel === WATCHING_PAGE_MAY_REPORT ||
    invokeContract[channel].effect === "read"
  );
}

/**
 * The one change a page that only watches may send: which card or record it shows
 * (`inf:screens:shown`), which changes nothing the person made and is how a program finds the
 * page to point (docs/web-view.md, "What a page may ask").
 */
export const WATCHING_PAGE_MAY_REPORT = "inf:screens:shown" satisfies CoreInvokeChannel;

/** Whether a setting asks for the web view at all. */
export function webViewAsked(setting: string | undefined): setting is string {
  if (setting === undefined) return false;
  const word = setting.trim().toLowerCase();
  return word !== "" && word !== "0" && word !== "false" && word !== "off" && word !== "no";
}

/**
 * Whether a `Host` header names a place a person could have typed for this
 * Mac: an address, `localhost`, a one-label name on the private network, or a
 * `.ts.net` name. Any other name is a page trying to reach this port through
 * a name of its own (DNS rebinding).
 */
export function hostIsOurs(header: string | undefined): boolean {
  if (!header) return false;
  let host: string;
  try {
    host = new URL(`http://${header}`).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (isIP(host) !== 0) return true;
  if (host === "localhost") return true;
  if (!host.includes(".")) return true;
  return host.endsWith(".ts.net");
}

function bearerOf(request: IncomingMessage): string | undefined {
  return /^Bearer (\S+)$/.exec(request.headers.authorization ?? "")?.[1];
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Whether a presented token is the run's, in time that does not depend on how much of it matched. */
export function tokenMatches(presented: string, expected: string): boolean {
  return timingSafeEqual(digest(presented), digest(expected));
}

/**
 * What the link door answers when asked for a code: the links, then a
 * terminal QR code of the tailnet link a phone opens, or a line saying none
 * listens on the tailnet.
 */
export function linkAnswerWithCode(links: readonly string[], tailnet: string | undefined): string {
  const lines = [
    ...links,
    "",
    ...(tailnet
      ? [...terminalCode(phoneCodeModules(tailnet)), "", tailnet]
      : // i18n-exempt: an HTTP body a tool gets, not the app's own window
        ["No tailnet address is listening, so there is no code for a phone."]),
  ];
  return `${lines.join("\n")}\n`;
}

/**
 * How a URL names one listening address and port. An IPv6 address goes in
 * brackets: bare, its colons run into the port's and no browser opens it.
 */
function hostAndPort(address: string, port: number): string {
  return isIP(address) === 6 ? `[${address}]:${port}` : `${address}:${port}`;
}

/** The link a person opens to one listening address, the run's token in its fragment. */
export function webViewLink(address: string, port: number, token: string): string {
  return `http://${hostAndPort(address, port)}/#${WEB_VIEW_TOKEN_KEY}=${token}`;
}

export async function startWebView(options: WebViewOptions): Promise<WebView> {
  const log = options.log ?? (() => {});
  const token = options.token ?? randomBytes(24).toString("base64url");
  const reach = options.reach ?? "watch";
  const allTailnet = webViewAsksAllTailnet(options.setting);
  const chosen = allTailnet ? undefined : tailnetAddress(webViewAddress(options.setting));
  // Loopback, plus this Mac's Tailscale address when the run names it, or
  // every one it has when the run says `tailnet`.
  const addresses = allTailnet
    ? [LOOPBACK_ADDRESS, ...tailnetInterfaceAddresses(options.interfaces)]
    : listenAddresses(chosen);
  // The key that asks for the link, and whether the link was shown.
  const linkKey = randomBytes(24).toString("base64url");
  let linkShown = false;
  const root = normalize(options.rendererDir);
  const reaches = new Set<string>(
    CORE_INVOKE_CHANNELS.filter((c) => !PROGRAM_ONLY_CHANNELS.has(c)),
  );
  const clients = new Set<WebSocket>();
  // The sockets let in with no key, pending ones included: dropped when the switch goes off.
  const keyless = new Set<WebSocket>();
  // Set once the web view closes: no socket is welcomed after that.
  let stopping = false;
  // Each connected page's send, and when the person last used it (a key, a press or focus there): the newest is the one a browser run goes to.
  const pages = new Map<
    WebSocket,
    { push: (c: PushChannel, p: unknown) => void; spoke: number; screen?: string }
  >();
  /** The bytes of the pushes each page's socket has not yet taken. */
  const waiting = new WeakMap<WebSocket, number>();
  const kept: ClientLogLine[] = [];
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });

  const stopPushes = options.onPush((channel, payload) => {
    for (const socket of clients) send(socket, { kind: "push", channel, payload });
  });

  const servers: Server[] = [];
  const bound: string[] = [];
  const links: string[] = [];
  /** The addresses that bound, in step with `bound` and `links`. */
  const listening: string[] = [];
  for (const address of addresses) {
    const server = createServer((request, response) => {
      void serve(request, response);
    });
    server.on("upgrade", (request, socket, head) => upgrade(request, socket, head));
    server.requestTimeout = 30_000;
    let failed: unknown;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen({ host: address, port: options.port }, () => {
        server.off("error", reject);
        resolve();
      });
    }).catch((caught) => {
      failed = caught;
    });
    if (failed !== undefined) {
      // One tailnet address that will not bind (an interface coming up, a
      // family this Mac lacks) leaves the others listening; loopback must bind.
      if (allTailnet && !peerIsLoopback(address)) {
        log(
          // i18n-exempt: a log line
          `web view: could not listen at ${hostAndPort(address, options.port)}: ${failed instanceof Error ? failed.message : String(failed)}`,
        );
        await close(server);
        continue;
      }
      stopPushes();
      await Promise.all(servers.map(close));
      throw failed;
    }
    servers.push(server);
    const port = (server.address() as AddressInfo).port;
    listening.push(address);
    bound.push(hostAndPort(address, port));
    links.push(webViewLink(address, port, token));
  }
  // The link a phone opens as a code: a tailnet address's, IPv4 before IPv6.
  const phoneLink = links.find((_, i) => !peerIsLoopback(listening[i])) ?? null;

  if (options.linkKeyFile) {
    const file = options.linkKeyFile;
    try {
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      await rm(file, { force: true });
      await writeFile(file, `${WEB_VIEW_KEY_HEADER}: ${linkKey}\n`, { mode: 0o600, flag: "wx" });
    } catch (caught) {
      stopPushes();
      await Promise.all(servers.map(close));
      throw caught;
    }
  }

  async function serve(
    request: IncomingMessage,
    response: import("node:http").ServerResponse,
  ): Promise<void> {
    const plain = (code: number, body: string) => {
      response.writeHead(code, {
        // i18n-exempt: a content type, not shown
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
      });
      response.end(body);
    };
    if (!peerIsOurs(request.socket.remoteAddress))
      // i18n-exempt: an HTTP body a browser's address bar gets, not the app's own window
      return plain(403, "Only this Mac and its tailnet reach the web view.");
    // i18n-exempt: an HTTP body a browser's address bar gets, not the app's own window
    if (!hostIsOurs(request.headers.host)) return plain(421, "Unrecognized host.");
    if (!originIsOurs(request))
      // i18n-exempt: an HTTP body a browser's address bar gets, not the app's own window
      return plain(403, "Another site's page cannot ask the web view.");
    let linkPath: string | undefined;
    try {
      linkPath = new URL(request.url ?? "/", "http://web-view.invalid").pathname;
    } catch {
      linkPath = undefined;
    }
    if (linkPath === WEB_VIEW_LINK_PATH) return showLink(request, plain);
    if (options.logPage && linkPath === LOG_PASS_PATH)
      return void (await swapLogPass(options.logPage, request, response, plain));
    // i18n-exempt: an HTTP body a browser's address bar gets, not the app's own window
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "GET only.");
    let pathname: string;
    try {
      pathname = decodeURIComponent(
        new URL(request.url ?? "/", "http://web-view.invalid").pathname,
      );
    } catch {
      // i18n-exempt: an HTTP body a browser's address bar gets, not the app's own window
      return plain(400, "Bad address.");
    }
    // i18n-exempt: an HTTP body a browser's address bar gets, not the app's own window
    if (pathname === WEB_VIEW_SOCKET_PATH) return plain(426, "Open this as a WebSocket.");
    // i18n-exempt: an HTTP body a browser's address bar gets, not the app's own window
    if (pathname.includes("\0")) return plain(400, "Bad address.");
    // A browser asks for the tab's icon on its own; the app ships none for a
    // tab, so say so plainly rather than leave a 404 in the page's console.
    if (pathname === "/favicon.ico") {
      response.writeHead(204, { "cache-control": "max-age=86400" });
      return void response.end();
    }
    if (pathname === USAGE_JSON_PATH && options.usage)
      return void (await serveUsage(options.usage, request, response, plain));
    if (pathname === WEB_VIEW_LOGS_PATH) return void (await readLogs(request, response, plain));
    if (options.logPage && isLogPath(pathname))
      return void (await serveLogPage(options.logPage, pathname, request, response, plain));
    const wanted = pathname === "/" ? "/index.html" : pathname;
    const file = normalize(join(root, wanted));
    // i18n-exempt: an HTTP body a browser's address bar gets, not the app's own window
    if (file !== root && !file.startsWith(root + sep)) return plain(404, "Not found.");
    try {
      const info = await stat(file);
      // i18n-exempt: an HTTP body a browser's address bar gets, not the app's own window
      if (!info.isFile()) return plain(404, "Not found.");
      response.writeHead(200, {
        "content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
        "content-length": info.size,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "referrer-policy": "no-referrer",
      });
      if (request.method === "HEAD") return void response.end();
      createReadStream(file)
        .on("error", () => response.destroy())
        .pipe(response);
    } catch {
      // i18n-exempt: an HTTP body a browser's address bar gets, not the app's own window
      plain(404, "Not found.");
    }
  }

  /**
   * The link, shown once and only on demand: to a request from this Mac's
   * loopback that carries no Origin (so no page can ask it) and the key the
   * run wrote to `linkKeyFile`. A second ask is refused: start the app again
   * for a new link.
   */
  function showLink(request: IncomingMessage, plain: (code: number, body: string) => void) {
    // i18n-exempt: an HTTP body a tool gets, not the app's own window
    if (request.method !== "POST") return plain(405, "POST only.");
    if (!peerIsLoopback(request.socket.remoteAddress) || request.headers.origin !== undefined)
      // i18n-exempt: an HTTP body a tool gets, not the app's own window
      return plain(403, "Ask for the link on this Mac, from a command.");
    const presented = request.headers[WEB_VIEW_KEY_HEADER];
    if (!options.linkKeyFile || typeof presented !== "string" || !tokenMatches(presented, linkKey))
      // i18n-exempt: an HTTP body a tool gets, not the app's own window
      return plain(401, "Key needed.");
    if (linkShown)
      // i18n-exempt: an HTTP body a tool gets, not the app's own window
      return plain(410, "The link was already shown. Start Infinitary again for a new one.");
    linkShown = true;
    // i18n-exempt: a log line
    log("web view: the link was shown once, on demand");
    if (!asksForCode(request)) return plain(200, `${links.join("\n")}\n`);
    // A phone reaches this Mac by its tailnet address alone.
    return plain(200, linkAnswerWithCode(links, phoneLink ?? undefined));
  }

  /** Whether the link request asks for a terminal QR code of the tailnet link too (`?qr=1`). */
  function asksForCode(request: IncomingMessage): boolean {
    try {
      return new URL(request.url ?? "/", "http://web-view.invalid").searchParams.get("qr") === "1";
    } catch {
      return false;
    }
  }

  /** Whether a request carries no Origin, or the Origin of a page this door served at the address it was reached by. */
  function originIsOurs(request: IncomingMessage): boolean {
    const origin = request.headers.origin;
    return origin === undefined || origin === `http://${request.headers.host}`;
  }

  /**
   * The crew and account use read, to the captain's own untagged tailnet
   * devices alone, with no key: the keyless hello's own check (`keylessPeer`,
   * which also reads the Open with no link switch). Loopback, any other peer
   * and any request carrying an Origin are refused; a browser sends no Origin on
   * a plain same-origin or no-cors GET, but another site's page cannot read that
   * answer, and a cross-site request it can read carries an Origin.
   */
  async function serveUsage(
    read: () => Promise<unknown>,
    request: IncomingMessage,
    response: import("node:http").ServerResponse,
    plain: (code: number, body: string) => void,
  ) {
    if (
      request.headers.origin !== undefined ||
      !(await keylessAdmitted(
        request.socket.remoteAddress ?? "",
        (address) => options.keylessPeer?.(address) ?? Promise.resolve(false),
      ))
    )
      // i18n-exempt: an HTTP body a tool gets, not the app's own window
      return plain(403, "Only your own devices on the tailnet read this, with no page asking.");
    let body: string;
    try {
      body = `${JSON.stringify(await read(), null, 2)}\n`;
    } catch (error) {
      // i18n-exempt: an HTTP body a tool gets, not the app's own window
      return plain(403, error instanceof Error ? error.message : "Not served.");
    }
    response.writeHead(200, {
      // i18n-exempt: a content type, not shown
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    response.end(request.method === "HEAD" ? undefined : body);
  }

  function isLogPath(pathname: string): boolean {
    return (
      pathname === LOG_PAGE_PATH || pathname === LOG_CONVERSATION_PATH || pathname === LOG_HOST_PATH
    );
  }

  /**
   * The log page and its two reads. The page is the one file of the built
   * renderer and asks nothing of its reader; each read needs a log link's key
   * as a bearer and answers every refusal the same way: one 401 that says
   * nothing of what was wrong. No CORS header is set, so a page of another
   * site cannot read an answer, and nothing is cached.
   */
  async function serveLogPage(
    page: WebViewLogPage,
    pathname: string,
    request: IncomingMessage,
    response: import("node:http").ServerResponse,
    plain: (code: number, body: string) => void,
  ): Promise<void> {
    // i18n-exempt: an HTTP body a tool gets, not the app's own window
    if (request.method !== "GET") return plain(405, "GET only.");
    if (pathname === LOG_PAGE_PATH) {
      const file = join(root, "log.html");
      try {
        const info = await stat(file);
        response.writeHead(200, {
          // i18n-exempt: a content type, not shown
          "content-type": "text/html; charset=utf-8",
          "content-length": info.size,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
          "x-frame-options": "DENY",
          "referrer-policy": "no-referrer",
        });
        createReadStream(file)
          .on("error", () => response.destroy())
          .pipe(response);
      } catch {
        // i18n-exempt: an HTTP body a browser's address bar gets, not the app's own window
        plain(404, "Not found.");
      }
      return;
    }
    const presented = bearerOf(request);
    const opened = presented ? page.open(presented) : null;
    if (!opened) return plain(401, LOG_KEY_NEEDED);
    const query = new URL(request.url ?? "/", "http://web-view.invalid").searchParams;
    const number = (name: string): number | undefined => {
      const value = query.get(name);
      return value !== null && /^\d{1,9}$/.test(value) ? Number(value) : undefined;
    };
    try {
      const answer =
        pathname === LOG_CONVERSATION_PATH
          ? await page.conversation({
              ...(query.get("before") === null ? {} : { before: query.get("before") as string }),
              ...(number("limit") === undefined ? {} : { limit: number("limit") }),
            })
          : await page.host({
              ...(number("lines") === undefined ? {} : { lines: number("lines") }),
              timing: query.get("timing") === "1",
              token,
            });
      // i18n-exempt: an HTTP body a tool gets, not the app's own window
      if (answer === null) return plain(404, "The conversation is not offered by this build.");
      response.writeHead(200, {
        // i18n-exempt: a content type, not shown
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      });
      response.end(JSON.stringify(answer));
    } catch {
      // i18n-exempt: an HTTP body a tool gets, not the app's own window
      plain(500, "Could not read.");
    }
  }

  /**
   * The log page's swap of the one-time pass its address carried for the key
   * its browser keeps. A POST, so no link or preload spends a pass, and every
   * refusal is the reads' own 401.
   */
  async function swapLogPass(
    page: WebViewLogPage,
    request: IncomingMessage,
    response: import("node:http").ServerResponse,
    plain: (code: number, body: string) => void,
  ): Promise<void> {
    // i18n-exempt: an HTTP body a tool gets, not the app's own window
    if (request.method !== "POST") return plain(405, "POST only.");
    const presented = bearerOf(request);
    let swapped: LogPassAnswer | null;
    try {
      swapped = presented ? page.swap(presented) : null;
    } catch {
      // i18n-exempt: an HTTP body a tool gets, not the app's own window
      return plain(500, "Could not make the link.");
    }
    if (!swapped) return plain(401, LOG_KEY_NEEDED);
    response.writeHead(200, {
      // i18n-exempt: a content type, not shown
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    response.end(JSON.stringify(swapped));
  }

  /**
   * The read endpoint: the lines pages reported, as JSON, for whoever holds
   * the run's token as a bearer. `?limit=` bounds the lines and `?refresh=1`
   * first asks every open page to send again what it still holds. It sets no
   * CORS header, so a page of another site cannot read the answer.
   */
  async function readLogs(
    request: IncomingMessage,
    response: import("node:http").ServerResponse,
    plain: (code: number, body: string) => void,
  ): Promise<void> {
    const presented = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1];
    // i18n-exempt: an HTTP body a tool gets, not the app's own window
    if (!presented || !tokenMatches(presented, token)) return plain(401, "Token needed.");
    const query = new URL(request.url ?? "/", "http://web-view.invalid").searchParams;
    const asked = Number(query.get("limit"));
    const limit =
      Number.isInteger(asked) && asked > 0 ? Math.min(asked, KEPT_LOG_LINES) : undefined;
    if (query.get("refresh") === "1" && clients.size > 0) {
      for (const ws of clients) send(ws, { kind: "logs-wanted" });
      await new Promise((resolve) => setTimeout(resolve, LOG_REFRESH_MS));
    }
    const body = JSON.stringify({ clients: clients.size, lines: clientLogs(limit) });
    response.writeHead(200, {
      // i18n-exempt: a content type, not shown
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    response.end(body);
  }

  function clientLogs(limit = DEFAULT_LOG_READ): ClientLogLine[] {
    return kept.slice(-limit);
  }

  function upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    const refuse = (line: string) => {
      // i18n-exempt: an HTTP status line a browser reads, not shown by the app
      socket.write(`HTTP/1.1 ${line}\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`);
      socket.destroy();
    };
    if (!peerIsOurs(request.socket.remoteAddress)) {
      // i18n-exempt: an HTTP status line a browser reads, not shown by the app
      refuse("403 Forbidden");
      return;
    }
    if (!hostIsOurs(request.headers.host)) {
      // i18n-exempt: an HTTP status line a browser reads, not shown by the app
      refuse("421 Misdirected Request");
      return;
    }
    const path = new URL(request.url ?? "/", "http://web-view.invalid").pathname;
    if (path !== WEB_VIEW_SOCKET_PATH) {
      // i18n-exempt: an HTTP status line a browser reads, not shown by the app
      refuse("404 Not Found");
      return;
    }
    // A page of another site is told apart by its Origin: only the page this
    // door served, at the address it was reached by, may open the socket.
    const origin = request.headers.origin;
    if (origin !== `http://${request.headers.host}`) {
      // i18n-exempt: an HTTP status line a browser reads, not shown by the app
      refuse("403 Forbidden");
      return;
    }
    if (clients.size >= MAX_CLIENTS) {
      // i18n-exempt: an HTTP status line a browser reads, not shown by the app
      refuse("503 Service Unavailable");
      return;
    }
    const from = request.socket.remoteAddress ?? "unknown";
    sockets.handleUpgrade(request, socket, head, (ws) => admit(ws, from));
  }

  function send(ws: WebSocket, frame: WebViewReplyFrame): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    const behind = waiting.get(ws) ?? 0;
    if (behind > MAX_WAITING_BYTES) {
      // i18n-exempt: a log line
      log("web view: closed a page that stopped reading; it reloads when it is back");
      // Not a close: its frame would wait behind everything the page is not reading.
      ws.terminate();
      return;
    }
    try {
      const text = JSON.stringify(frame);
      if (frame.kind !== "push") {
        ws.send(text);
        return;
      }
      const bytes = Buffer.byteLength(text);
      waiting.set(ws, behind + bytes);
      ws.send(text, () => waiting.set(ws, (waiting.get(ws) ?? 0) - bytes));
    } catch (caught) {
      log(
        // i18n-exempt: a log line
        `web view: a frame could not be sent: ${caught instanceof Error ? caught.message : String(caught)}`,
      );
    }
  }

  function admit(ws: WebSocket, from: string): void {
    let welcomed = false;
    // What this page has told us: lines already kept, and how many it may still report.
    const heard = new Set<string>();
    let windowStart = 0;
    let used = 0;
    let dropped = 0;
    let gone: (() => void)[] = [];
    const client: WebViewClient = {
      push: (channel, payload) => send(ws, { kind: "push", channel, payload }),
    };
    const viewer: BrowserViewer = {
      show: (frame) => client.push("inf:browser:frame", frame),
      onGone: (listener) => gone.push(listener),
      // The connection says what the page may do and where it is, never the page (`pageReport`).
      page: { reach, computer: undefined },
    };
    // i18n-exempt: a close reason on the wire, read by the page's code
    const hello = setTimeout(() => ws.close(4401, "No hello."), HELLO_MS);
    // Set while a keyless hello from a tailnet peer waits on the check; a frame before welcome still closes the socket.
    let pendingKeyless = false;

    function welcome(): void {
      if (stopping || ws.readyState !== WebSocket.OPEN) return;
      welcomed = true;
      clearTimeout(hello);
      clients.add(ws);
      pages.set(ws, { push: client.push, spoke: Date.now() });
      send(ws, { kind: "welcome" });
    }

    ws.on("message", (raw: RawData, isBinary: boolean) => {
      // A socket already closing, such as a page the switch dropped, is served nothing more.
      if (ws.readyState !== WebSocket.OPEN) return;
      // i18n-exempt: a close reason on the wire, read by the page's code
      if (isBinary) return void ws.close(4400, "Text frames only.");
      let frame: ReturnType<typeof webViewRequestFrame.safeParse>;
      try {
        frame = webViewRequestFrame.safeParse(JSON.parse(raw.toString()));
      } catch {
        // i18n-exempt: a close reason on the wire, read by the page's code
        return void ws.close(4400, "Not JSON.");
      }
      // i18n-exempt: a close reason on the wire, read by the page's code
      if (!frame.success) return void ws.close(4400, "Not a frame.");
      const asked = frame.data;
      if (asked.kind === "hello") {
        if (welcomed || pendingKeyless) return;
        if (asked.token === undefined) {
          // Loopback keeps the key; a tailnet peer is let in only when the check admits its address.
          pendingKeyless = true;
          keyless.add(ws);
          void keylessAdmitted(
            from,
            (plain) => options.keylessPeer?.(plain) ?? Promise.resolve(false),
          ).then((allowed) => {
            pendingKeyless = false;
            // i18n-exempt: a close reason on the wire, read by the page's code
            if (!allowed) return void ws.close(4401, "Wrong token.");
            welcome();
          });
          return;
        }
        // i18n-exempt: a close reason on the wire, read by the page's code
        if (!tokenMatches(asked.token, token)) return void ws.close(4401, "Wrong token.");
        return welcome();
      }
      // i18n-exempt: a close reason on the wire, read by the page's code
      if (!welcomed) return void ws.close(4401, "Hello first.");
      if (asked.kind === "active") {
        const page = pages.get(ws);
        if (page) page.spoke = Date.now();
        return;
      }
      if (asked.kind === "log") return report(asked.page, asked.entries);
      void answer(asked.id, asked.channel, asked.args);
    });

    /**
     * Keeps what a page reports: cut to a size, redacted, rate limited per
     * page, and written to the host's log with the page's address and id.
     */
    function report(page: string, entries: WebViewLogEntry[]): void {
      const now = Date.now();
      if (now - windowStart >= LOG_WINDOW_MS) {
        if (dropped > 0)
          // i18n-exempt: a log line
          keep(page, "warn", `${dropped} more lines were not kept (too many at once)`);
        windowStart = now;
        used = 0;
        dropped = 0;
      }
      for (const entry of entries) {
        const key = `${page}:${entry.seq}`;
        if (heard.has(key)) continue;
        if (used >= LOG_BUDGET) {
          dropped++;
          continue;
        }
        used++;
        heard.add(key);
        if (heard.size > KEPT_LOG_LINES) heard.delete(heard.values().next().value as string);
        keep(page, entry.level, entry.text);
      }
    }

    function keep(page: string, level: ClientLogLine["level"], raw: string): void {
      const text = redactLogText(raw, token)
        .slice(0, WEB_VIEW_LOG_TEXT_MAX)
        .replace(/[\r\n]+/g, " | ");
      const safePage = page.replace(/[^\w-]/g, "").slice(0, 36) || "page";
      kept.push({ at: Date.now(), client: from, page: safePage, level, text });
      if (kept.length > KEPT_LOG_LINES) kept.splice(0, kept.length - KEPT_LOG_LINES);
      // i18n-exempt: a log line
      log(`web view client [${from} page=${safePage}] ${level}: ${text}`);
    }

    /** Names the computer this page is on, and the screen it claims, before its report is kept. */
    async function namePage(args: unknown[]): Promise<void> {
      const claimed = (args[0] as { screen?: unknown } | undefined)?.screen;
      const page = pages.get(ws);
      if (page && typeof claimed === "string" && isPageScreenId(claimed)) page.screen = claimed;
      if (viewer.page && viewer.page.computer === undefined)
        viewer.page.computer = peerIsLoopback(from)
          ? undefined
          : await Promise.resolve(options.pageComputer?.(plainAddress(from))).catch(
              () => undefined,
            );
    }

    async function answer(id: number, channel: string, args: unknown[]): Promise<void> {
      try {
        const local = options.local[channel];
        let value: unknown;
        if (local) {
          if (reach === "watch" && options.localChanges?.has(channel)) throw new Error(WATCH_ONLY);
          value = await local(args, client);
        } else if (reaches.has(channel)) {
          if (!reachAllows(reach, channel as CoreInvokeChannel)) throw new Error(WATCH_ONLY);
          if (channel === WATCHING_PAGE_MAY_REPORT) await namePage(args);
          value = await options.dispatch(channel as CoreInvokeChannel, args, viewer);
        } else throw new Error(NOT_IN_A_BROWSER);
        send(ws, { kind: "answer", id, ok: true, value: value === undefined ? null : value });
      } catch (caught) {
        send(ws, {
          kind: "answer",
          id,
          ok: false,
          error: caught instanceof Error ? caught.message : String(caught),
        });
      }
    }

    ws.on("close", () => {
      keyless.delete(ws);
      clearTimeout(hello);
      clients.delete(ws);
      pages.delete(ws);
      const heard = gone;
      gone = [];
      for (const listener of heard) listener();
    });
    ws.on("error", () => ws.terminate());
  }

  // i18n-exempt: a log line
  log(
    `web view: listening at ${bound.join(", ")}, ${reach === "full" ? "with the captain's full reach" : "watching (read requests alone)"}`,
  );
  if (options.linkKeyFile)
    // i18n-exempt: a log line; it names the key's file, never the key or the link
    log(
      `web view: show its link once with: curl -sX POST -H @'${options.linkKeyFile}' 'http://${bound[0]}${WEB_VIEW_LINK_PATH}?qr=1'`,
    );
  return {
    addresses: bound,
    links,
    phoneLink,
    token,
    reach,
    clientLogs,
    activePage(screen) {
      let newest: { push: (c: PushChannel, p: unknown) => void; spoke: number } | undefined;
      for (const page of pages.values()) {
        if (screen !== undefined && page.screen !== screen) continue;
        if (!newest || page.spoke >= newest.spoke) newest = page;
      }
      const chosen = newest;
      if (!chosen) return undefined;
      return {
        reach,
        page: {
          isDestroyed: () => false,
          send: (channel, payload) => chosen.push(channel as PushChannel, payload),
        },
      };
    },
    dropKeyless() {
      // i18n-exempt: a close reason on the wire, read by the page's code
      for (const ws of keyless) ws.close(4401, "Wrong token.");
      keyless.clear();
    },
    async close() {
      stopping = true;
      stopPushes();
      // Every socket the server holds, welcomed or still on its hello, so the server closes at once.
      for (const ws of sockets.clients) ws.terminate();
      await Promise.all(servers.map(close));
      if (options.linkKeyFile) await rm(options.linkKeyFile, { force: true });
    },
  };
}

function close(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}
