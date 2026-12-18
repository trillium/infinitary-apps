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

export const logLinksViewSchema = z.strictObject({ links: z.array(logLinkViewSchema) });
export type LogLinksView = z.infer<typeof logLinksViewSchema>;

export const logLinkChangeSchema = z.union([
  z.strictObject({ make: z.strictObject({ name: logLinkNameSchema }) }),
  z.strictObject({ end: z.strictObject({ id: z.string().min(1).max(64) }) }),
]);
export type LogLinkChange = z.infer<typeof logLinkChangeSchema>;

/**
 * What a change answers. `path` is the page's path with the key in its
 * fragment (`/log#key=...`), answered once to the pressing window and only for
 * `make`; the window adds the address it reaches this computer by. Null
 * otherwise.
 */
export const logLinkChangeResultSchema = z.strictObject({
  view: logLinksViewSchema,
  path: z.string().max(256).nullable(),
});
export type LogLinkChangeResult = z.infer<typeof logLinkChangeResultSchema>;

/** One conversation entry as the page draws it. */
export const logEntrySchema = z.strictObject({
  /** Its place in the whole conversation, oldest 0; the cursor counts in these. */
  n: z.number().int(),
  id: z.string(),
  at: z.number(),
  kind: z.string(),
  text: z.string(),
  toolName: z.string().optional(),
  isError: z.boolean().optional(),
});
export type LogEntry = z.infer<typeof logEntrySchema>;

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
  /** Where the lines were read, in words, or null when they came from the run's file. */
  note: string | null;
  /** Whether the file held older lines than these. */
  truncated: boolean;
};
