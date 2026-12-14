import { z } from "zod";

/**
 * The one search over cards, tasks and knowledge (docs/search.md): words go
 * in, rows with a snippet come out. Every door - command search, the
 * terminal, the connector, the first mate's tasks tool - asks this read.
 */

export const SEARCH_KINDS = ["card", "task", "knowledge"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export const SEARCH_STATES = ["open", "closed", "any"] as const;
export type SearchState = (typeof SEARCH_STATES)[number];

/** Where in a record the words matched. */
export const SEARCH_PLACES = [
  "title",
  "key",
  "body",
  "thread",
  "reports",
  "ending",
  "aliases",
] as const;
export type SearchPlace = (typeof SEARCH_PLACES)[number];

export const SEARCH_WORDS_MAX = 200;
export const SEARCH_LIMIT_DEFAULT = 20;
export const SEARCH_LIMIT_MAX = 50;
/** A snippet's most characters. */
export const SEARCH_SNIPPET_MAX = 160;

export const searchArgsSchema = z.strictObject({
  words: z.string().max(SEARCH_WORDS_MAX),
  kinds: z.array(z.enum(SEARCH_KINDS)).max(3).optional(),
  state: z.enum(SEARCH_STATES).optional(),
  /** A project's id or name. */
  project: z.string().max(120).optional(),
  /** Milliseconds since the epoch: only rows at or after it. */
  since: z.number().int().nonnegative().optional(),
  /** Milliseconds since the epoch: only rows before it. */
  until: z.number().int().nonnegative().optional(),
  limit: z.number().int().min(1).max(SEARCH_LIMIT_MAX).optional(),
  cursor: z.string().max(64).optional(),
});
export type SearchArgs = z.infer<typeof searchArgsSchema>;

export const searchRowSchema = z.strictObject({
  kind: z.enum(SEARCH_KINDS),
  id: z.string(),
  /** The task's key; a card carries its task's. */
  key: z.string().nullable(),
  title: z.string(),
  /** A card: open or closed. A task: open, active, done or dropped. */
  state: z.string(),
  project: z.string().nullable(),
  /** When it last changed, in milliseconds since the epoch. */
  when: z.number().nullable(),
  /** The place the words matched. */
  where: z.enum(SEARCH_PLACES),
  snippet: z.string().max(SEARCH_SNIPPET_MAX),
});
export type SearchRow = z.infer<typeof searchRowSchema>;

export const searchAnswerSchema = z.strictObject({
  rows: z.array(searchRowSchema),
  total: z.number().int().nonnegative(),
  /** Pass as `cursor` for the next page; null on the last. */
  next: z.string().nullable(),
  /** True while the index is still being built, so rows may be missing. */
  building: z.boolean(),
});
export type SearchAnswer = z.infer<typeof searchAnswerSchema>;
