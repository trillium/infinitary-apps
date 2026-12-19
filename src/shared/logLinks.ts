import { z } from "zod";

/**
 * Log links (docs/web-view.md, "The log page"): one read-only grant per
 * device, made by the captain's press in Settings, Integrations, Log links, or
 * by the device's own browser when it swaps a one-time pass (`LogPasses`).
 * A view lists them and never carries a key.
 */

/** The longest device name a link keeps. */
export const LOG_LINK_NAME_MAX = 40;

/** The fragment key the link carries, which the page takes out of the address. */
export const LOG_LINK_KEY_PARAM = "key";

/** The fragment a one-time pass rides in, which the page swaps for a link of its own. */
export const LOG_PASS_PARAM = "open";

/** The page, the swap of a pass and the two reads it makes, on the web view's own listener. */
export const LOG_PAGE_PATH = "/log";
export const LOG_PASS_PATH = "/log/api/open";
export const LOG_CONVERSATION_PATH = "/log/api/conversation";
export const LOG_HOST_PATH = "/log/api/host";

/** How long a pass waits for a browser to swap it: long enough to turn a phone's tailnet on and reload. */
export const LOG_PASS_LIFE_MS = 5 * 60_000;

/** What the card's Open the log button passes to `open-card-page`: no page's id, which starts with `pg-`. */
export const LOG_PAGE_CARD_ARG = "log";

/** The most the conversation read answers at once, and what it answers by default. */
export const LOG_CONVERSATION_LIMIT_MAX = 500;
export const LOG_CONVERSATION_LIMIT_DEFAULT = 200;
/** The most host log lines one read answers, and what it answers by default. */
export const LOG_HOST_LINES_MAX = 5000;
export const LOG_HOST_LINES_DEFAULT = 2000;
/** The most of the host log's end one read looks at. */
export const LOG_HOST_TAIL_BYTES = 2 * 1024 * 1024;
/** A host log line is cut here. */
export const LOG_HOST_LINE_MAX = 2000;

export const logLinkNameSchema = z.string().trim().min(1).max(LOG_LINK_NAME_MAX);

export const logLinkViewSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  /** Milliseconds since 1970. */
  made: z.number(),
  /** Null until the link has read anything. */
  lastRead: z.number().nullable(),
});
export type LogLinkView = z.infer<typeof logLinkViewSchema>;

export const logLinksViewSchema = z.strictObject({
  links: z.array(logLinkViewSchema),
  /** Where the computer keeping these links serves the log page, as a URL names it (`host:port`), or null while its web view is off. */
  page: z.string().nullable(),
});
export type LogLinksView = z.infer<typeof logLinksViewSchema>;

export const logLinkChangeSchema = z.union([
  z.strictObject({ make: z.strictObject({ name: logLinkNameSchema }) }),
  z.strictObject({ end: z.strictObject({ id: z.string().min(1).max(64) }) }),
]);
export type LogLinkChange = z.infer<typeof logLinkChangeSchema>;

/**
 * What a change answers. `link` is the whole address with the key in its
 * fragment (`http://<computer>:<port>/log#key=...`), built by the computer
 * that keeps the links and answered once to the pressing window, only for
 * `make`; null otherwise.
 */
export const logLinkChangeResultSchema = z.strictObject({
  view: logLinksViewSchema,
  link: z.string().max(512).nullable(),
});
export type LogLinkChangeResult = z.infer<typeof logLinkChangeResultSchema>;

/** One conversation entry as the page draws it. */
export type LogEntry = {
  /** Its place in the whole conversation, oldest 0; the cursor counts in these. */
  n: number;
  id: string;
  at: number;
  kind: string;
  text: string;
  toolName?: string;
  isError?: boolean;
};

export type LogConversationAnswer = {
  entries: LogEntry[];
  /** The `before` that reads the entries older than these, or null when these start the conversation. */
  cursor: string | null;
  /** How many entries the conversation holds. */
  total: number;
  /** Whether the first mate is working a turn now. */
  live: boolean;
};

/** What a swapped pass answers: the link's key, which that browser keeps. */
export type LogPassAnswer = { key: string };

export type LogHostAnswer = {
  lines: string[];
  /** Why there are no lines to read, or null when they came from the run's file. */
  note: "no-file" | "unreadable" | null;
  /** Whether the file held older lines than these. */
  truncated: boolean;
};

/**
 * The address a device on the tailnet reaches a web view by: a tailnet address
 * when one listens, else loopback; null while the web view is off.
 */
export function logPageAddress(web: { on: boolean; addresses: readonly string[] }): string | null {
  if (!web.on) return null;
  const away = web.addresses.find((one) => !/^(127\.|localhost|\[::1\])/.test(one));
  return away ?? web.addresses[0] ?? null;
}

const PASS_FRAGMENT = new RegExp(`^#${LOG_PASS_PARAM}=[A-Za-z0-9_-]{32}$`);

/** Whether a URL's host is one the web view serves a tailnet device at: a Tailscale address, a one-label name or a `.ts.net` name. */
function tailnetHost(host: string): boolean {
  const v4 = /^100\.(\d+)\.\d+\.\d+$/.exec(host);
  if (v4) return Number(v4[1]) >= 64 && Number(v4[1]) <= 127;
  if (host.startsWith("[")) return host.startsWith("[fd7a:115c:a1e0:");
  return /^[a-z0-9-]*[a-z][a-z0-9-]*$/.test(host) || host.endsWith(".ts.net");
}

/**
 * Whether an address is the one a pass opens the log page at: plain http,
 * which the tailnet encrypts, to exactly this page with a pass and nothing
 * else. A window's browser opener refuses every other plain http address off
 * this computer (`isAllowedOpenExternalUrl`).
 */
export function isLogPassAddress(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "http:" &&
    url.username === "" &&
    url.password === "" &&
    url.pathname === LOG_PAGE_PATH &&
    url.search === "" &&
    PASS_FRAGMENT.test(url.hash) &&
    tailnetHost(url.hostname)
  );
}
