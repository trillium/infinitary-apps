import { z } from "zod";
import { cardAuthorSchema } from "./cards";
import { screenStepSchema } from "./fork_screenStep";

/**
 * One search over open and ended cards (docs/connector.md, "Searching
 * cards"): what `inf:cards:search` takes and answers. The filter crosses as
 * it was written and the core reads it (`readCardFilter`), so a refusal
 * names the field or operator in words, not as a schema path.
 */

/** What a filter's conditions are on, in the order a refusal lists them. */
export const CARD_SEARCH_FIELDS = [
  "status",
  "title",
  "body",
  "task",
  "project",
  "from",
  "created",
  "updated",
  "closed",
  "screen_step",
] as const;
export const CARD_SEARCH_GROUPS = ["and", "or", "not"] as const;
export const CARD_SEARCH_STATUSES = ["open", "closed", "all"] as const;

/** A page's cards when the search names no limit, and the most one page holds. */
export const CARD_SEARCH_PAGE = 40;
export const CARD_SEARCH_LIMIT_MAX = 80;

/** `listed` also reads the open cards an automation's run card lists in their place, which the stack leaves out. */
export const cardsListOptionsSchema = z.strictObject({ listed: z.boolean().optional() });
export type CardsListOptions = z.infer<typeof cardsListOptionsSchema>;

export const cardSearchRequestSchema = z.strictObject({
  filter: z.unknown().optional(),
  limit: z.number().int().min(1).max(CARD_SEARCH_LIMIT_MAX).optional(),
  /** `next` of the page before, with the same filter. */
  cursor: z.string().min(1).max(1024).optional(),
  /**
   * Narrows the search to one project's cards, for a program the captain
   * limited to it: `open` holds the open cards that program reads.
   */
  within: z
    .strictObject({ project: z.string().min(1).max(128), open: z.array(z.string().max(128)) })
    .optional(),
});
export type CardSearchRequest = z.infer<typeof cardSearchRequestSchema>;

export const cardSearchRowSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  status: z.enum(["open", "closed"]),
  from: cardAuthorSchema,
  /** The key of the card's task; absent for a card filed under none. */
  task: z.string().optional(),
  created: z.number(),
  /** When the card ended; absent while it is open. */
  ended: z.number().optional(),
  /** The newest of its raising, revisions, thread lines and end. */
  updated: z.number(),
  offerId: z.string().optional(),
  lifecycleId: z.string().optional(),
  /** What the card needs from the captain's screen, when it is marked. */
  screenStep: screenStepSchema.optional(),
});
export type CardSearchRow = z.infer<typeof cardSearchRowSchema>;

export const cardSearchAnswerSchema = z.strictObject({
  /** Newest first: an ended card by when it ended, an open one by when it was raised. */
  cards: z.array(cardSearchRowSchema),
  /** The cursor of the next page; absent on the last. */
  next: z.string().optional(),
  /** Set when the filter named no status, so only open cards were read. */
  openOnly: z.literal(true).optional(),
});
export type CardSearchAnswer = z.infer<typeof cardSearchAnswerSchema>;
