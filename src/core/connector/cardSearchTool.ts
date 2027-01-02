import {
  CARD_SEARCH_LIMIT_MAX,
  CARD_SEARCH_PAGE,
  CARD_SEARCH_STATUSES,
  type CardSearchAnswer,
} from "@shared/cardSearch";
import { cardAuthorSchema } from "@shared/cards";
import { SCREEN_STEP_KINDS, screenStepWire } from "@shared/fork_screenStep";
import { z } from "zod";

/**
 * The `cards` tool's search (docs/connector.md, "Searching cards"): the
 * words and shapes a program reads. The core reads the filter itself, so
 * `cardFilterShown` only describes it, with one level of its groups. A
 * client, limited to one project, is told of no field it is refused.
 */

const contains = z.strictObject({ contains: z.string().min(1) });
const dates = z
  .strictObject({ after: z.string().optional(), before: z.string().optional() })
  .describe('A day, "2026-12-01", or a time with its zone, "2026-12-01T09:30:00Z"');
const inner = z.record(z.string(), z.unknown()).describe("A filter of these same fields");

const everyField = z.strictObject({
  status: z.enum(CARD_SEARCH_STATUSES).optional(),
  title: contains.optional(),
  body: contains.optional(),
  task: z.string().optional(),
  project: z.string().optional(),
  from: cardAuthorSchema.optional(),
  created: dates.optional(),
  updated: dates.optional(),
  closed: dates.optional(),
  screen_step: z
    .union([
      z.literal(true),
      z.strictObject({
        where: z.string().min(1).optional(),
        kind: z.enum(SCREEN_STEP_KINDS).optional(),
      }),
    ])
    .optional(),
  and: z.array(inner).min(1).optional(),
  or: z.array(inner).min(1).optional(),
  not: inner.optional(),
});

export const cardFilterShown = (client: boolean): z.ZodType =>
  client ? everyField.omit({ from: true, project: true }) : everyField;

export function cardsDescription(client: boolean): string {
  // i18n-exempt: read by the connected program, never shown to a person
  const taskEnd = client ? "." : "; project its key or name; from host, firstmate or crewmate.";
  // i18n-exempt: read by the connected program, never shown to a person
  const waitsEnd = client
    ? "."
    : ", and while another task holds its screen with a pointer step there, waits_for, the holding card's id: leave the step while a read of it still carries waits_for, since the holding task keeps the screen until its last such step there ends.";
  // i18n-exempt: read by the connected program, never shown to a person
  return [
    "Open cards with their version and buttons; held_back names each button this program cannot press now, with the grants it lacks. With task, a task's key, every card that task showed, open and past, newest first, with how each past one ended; card reads a past one by its id.",
    `With filter, one search over open and ended cards, newest first: {"status": "closed"}, or {"status": "all", "title": {"contains": "grants"}}. Fields side by side must all match.`,
    `status is open, closed or all; left out, only open cards are read, except by a filter that asks for one task or a closed date. title and body take contains, in any case; task a task's key${taskEnd} created, updated and closed take after, before or both, and leave out the day or time they name: a day is the whole day on the clock of the computer the cards are on, while the times in an answer are UTC. and and or take a list of filters, not takes one.`,
    `screen_step is true for the cards that need the captain's hands on a screen, or {"where": "task browser"} and {"kind": "sign-in"} for those at one place or of one kind; every row and card read carries its screen_step, where, kind, input when it has one, open and why_only_you${waitsEnd}`,
    `limit is a page's cards, ${CARD_SEARCH_PAGE} unless set and ${CARD_SEARCH_LIMIT_MAX} at most; when more match, next_cursor sent back as cursor with the same filter reads the next page.`,
  ].join(" ");
}

/** Said under an answer whose filter named no status, so a search for an ended card that finds none says why. */
const OPEN_ONLY =
  'Only open cards were read, since the filter names no status; add "status": "closed" or "all" for ended ones.';

/** What a program reads of a search; a client reads no author and no task, as in its `cards` rows. */
export function searchedCards(
  answer: CardSearchAnswer,
  client: boolean,
  /** Each waiting card with the card holding its screen; a client reads none, since the holder may be another project's. */
  screenWaits?: ReadonlyMap<string, string>,
): Record<string, unknown> {
  return {
    cards: answer.cards.map((one) => ({
      id: one.id,
      title: one.title,
      status: one.status,
      ...(client ? {} : { from: one.from }),
      ...(one.task && !client ? { task: one.task } : {}),
      created: new Date(one.created).toISOString(),
      ...(one.ended === undefined ? {} : { ended: new Date(one.ended).toISOString() }),
      updated: new Date(one.updated).toISOString(),
      version: `${one.offerId ?? ""}/${one.lifecycleId ?? ""}`,
      ...(one.screenStep
        ? {
            screen_step: screenStepWire(
              one.screenStep,
              client || one.ended !== undefined ? undefined : screenWaits?.get(one.id),
            ),
          }
        : {}),
    })),
    ...(answer.next ? { next_cursor: answer.next } : {}),
    ...(answer.openOnly ? { note: OPEN_ONLY } : {}),
  };
}
