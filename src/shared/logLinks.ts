import { z } from "zod";

/**
 * Log links (docs/web-view.md, "The log page"): one read-only grant per
 * device, made by the captain's press in Settings, Integrations, Log links.
 * A view lists them and never carries a key.
 */

/** The longest device name a link keeps. */
export const LOG_LINK_NAME_MAX = 40;

/** The fragment key the link carries, which the page takes out of the address. */
export const LOG_LINK_KEY_PARAM = "key";

/** The page, and the two reads it makes, on the web view's own listener. */
export const LOG_PAGE_PATH = "/log";
export const LOG_CONVERSATION_PATH = "/log/api/conversation";
export const LOG_HOST_PATH = "/log/api/host";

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
