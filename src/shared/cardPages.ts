import { z } from "zod";

/**
 * A curated page of cards (`docs/card-pages.md`): the few cards an agent
 * gathered for the captain to decide in one place. The agent names card ids
 * and a title; the home keeps the page and its key, and only the captain's
 * own window or phone is ever shown the address.
 */

/** Most cards one page holds. */
export const CARD_PAGE_MAX_CARDS = 12;
/** The longest title, in characters. */
export const CARD_PAGE_TITLE_MAX = 64;
/** The longest why, one line, in characters. */
export const CARD_PAGE_WHY_MAX = 200;
/** How long a page stays up when its cards stay open: 7 days. */
export const CARD_PAGE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
/** The key's size in bytes: 192 bits. */
export const CARD_PAGE_KEY_BYTES = 24;
/** Most pages that are up at once. */
export const CARD_PAGE_MAX_LIVE = 8;
/** The port the pages listen on; another free one when it is taken. */
export const CARD_PAGE_PORT = 47627;
/** A page's path on its server, and the fragment that carries its key. */
export const CARD_PAGE_PATH = "/c/";
export const CARD_PAGE_KEY_FRAGMENT = "key";
/** The request header the page sends its key in. */
export const CARD_PAGE_KEY_HEADER = "x-infinitary-page-key";

/** The host operations of a page's note; the key never rides either argument. */
export const OPEN_CARD_PAGE_OP = "open-card-page" as const;
export const END_CARD_PAGE_OP = "end-card-page" as const;

/** What the first mate's own gather names as the asking task. */
export const CARD_PAGE_FIRSTMATE_ASKER = "firstmate";

/** The id of the one host note that offers a page. */
export function cardPageNoteId(pageId: string): string {
  return `card-page-${pageId}`;
}

/** What `gather_cards` takes, from either runtime or a computer that runs work. */
export const gatherCardsInputSchema = z.object({
  cardIds: z.array(z.string().min(1)).min(1).max(CARD_PAGE_MAX_CARDS),
  title: z.string().min(1).max(CARD_PAGE_TITLE_MAX),
  why: z.string().max(CARD_PAGE_WHY_MAX).optional(),
});
export type GatherCardsInput = z.infer<typeof gatherCardsInputSchema>;
