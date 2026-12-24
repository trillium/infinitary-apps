import { z } from "zod";

/**
 * Card ids as words write them (the design skill's "Card ids"): `card-` then
 * lowercase letters and digits joined by single hyphens, as the first mate's
 * `card-fm-165-fe1b84` and a crewmate's `card-<task id>-<slug>` are. An id is
 * a word of its own: sentence punctuation after it (`card-fm-157-5404fe:`)
 * is not part of it, while `xcard-a`, `Card-a` and `card-a_b` name no card.
 * Shape is only a candidate: the computer keeps the cards (`cards.named`),
 * and a word links only once it says it keeps that card, so prose such as
 * `card-in-front` stays plain. Generated into the phone's contract
 * (`PhoneCardIdRule`), whose splitter the phone's kit tests hold to
 * `cardIdParts`.
 */
export const CARD_ID_IN_TEXT = "(?<![A-Za-z0-9_-])card-[a-z0-9]+(?:-[a-z0-9]+)*(?![A-Za-z0-9_-])";

/** The longest id a card has; a longer card-shaped word names none. */
export const CARD_ID_MAX_CHARS = 128;

/** How many ids one `cards.named` read carries, and so how many one body may link. */
export const CARD_IDS_PER_READ = 64;

export function cardIdsIn(text: string): string[] {
  const ids: string[] = [];
  for (const match of text.matchAll(new RegExp(CARD_ID_IN_TEXT, "g"))) {
    if (match[0].length > CARD_ID_MAX_CHARS || ids.includes(match[0])) continue;
    ids.push(match[0]);
    if (ids.length === CARD_IDS_PER_READ) break;
  }
  return ids;
}

/** A stretch of words, or an id to draw as a link. */
export type CardIdPart = { text: string } | { card: string };

/**
 * `text` cut where it writes an id `linked` accepts: the words between stay as
 * written, and every other card-shaped word stays in them.
 */
export function cardIdParts(text: string, linked: (id: string) => boolean): CardIdPart[] {
  const parts: CardIdPart[] = [];
  let at = 0;
  for (const match of text.matchAll(new RegExp(CARD_ID_IN_TEXT, "g"))) {
    if (match[0].length > CARD_ID_MAX_CHARS || !linked(match[0])) continue;
    if (match.index > at) parts.push({ text: text.slice(at, match.index) });
    parts.push({ card: match[0] });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

/**
 * Where a card the computer keeps now is: `stage` on the captain's stage,
 * `aside` put aside, `ended` closed, which opens as a past card.
 */
export const CARD_PLACES = ["stage", "aside", "ended"] as const;
export type CardPlace = (typeof CARD_PLACES)[number];

/** One card `cards.named` found: ids the computer keeps no card for are left out. */
export const namedCardSchema = z.strictObject({
  id: z.string().min(1).max(CARD_ID_MAX_CHARS),
  title: z.string(),
  place: z.enum(CARD_PLACES),
});
export type NamedCard = z.infer<typeof namedCardSchema>;
