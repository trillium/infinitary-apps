import { z } from "zod";
import type { Card } from "./connectorTools";
import { ToolConflict } from "./toolRefusals";

/**
 * The `read_cards` and `done_many` tools (docs/connector.md, "Many cards in
 * one call"). Each takes what it runs through `BatchDeps`, so the card reads
 * and presses stay the ones `card` and `done` use.
 */

/** The most cards one read_cards or done_many call takes; a longer list is refused with this number. */
export const BATCH_MAX = 50;

const id = z.string().min(1).max(128);

export type DoneEntry = {
  card: string;
  version: string;
  words?: string;
  files?: { name: string; text: string }[];
  images?: { mimeType: string; data: string; name?: string }[];
};

export type BatchDeps = {
  /** The open cards, which a read lists once for every id of a call. */
  open: (service: string) => Promise<Card[]>;
  readOne: (
    input: { card: string; full?: boolean; thread?: boolean },
    service: string,
    open: Card[],
  ) => Promise<Record<string, unknown>>;
  doneOne: (input: DoneEntry, service: string) => Promise<Record<string, unknown>>;
};

/**
 * What a program reads of an error one card's work threw: any error, so one
 * card's failure (a note redrawn or closed since, words on a card that is not
 * a note) never costs the rows already made. A card redrawn or closed since
 * carries the card as it is now.
 */
function refusal(error: unknown): { error: string; now?: unknown } {
  return {
    error: error instanceof Error ? error.message : String(error),
    ...(error instanceof ToolConflict ? { now: error.now } : {}),
  };
}

export function readCardsTool(deps: BatchDeps) {
  return {
    name: "read_cards",
    ability: "read" as const,
    switch: "batch" as const,
    description: `Several cards in one call, each as card reads it: its words, buttons, questions and version. Use it instead of card in a loop. Takes up to ${BATCH_MAX} ids; full and thread apply to every card. Answers { cards } in the order asked, one row each: the card as card answers it, or { id, error } for one that cannot be read, such as an id that names no card, so one failing card never hides the rest.`,
    input: z.strictObject({
      cards: z.array(id).min(1).max(BATCH_MAX),
      full: z.boolean().optional(),
      thread: z.boolean().optional(),
    }),
    run: async (
      input: { cards: string[]; full?: boolean; thread?: boolean },
      caller: { service: string },
    ) => {
      const open = await deps.open(caller.service);
      const rows: Record<string, unknown>[] = [];
      for (const card of input.cards) {
        try {
          rows.push(await deps.readOne({ ...input, card }, caller.service, open));
        } catch (error) {
          const refused = refusal(error);
          rows.push({ id: card, error: refused.error });
        }
      }
      return { cards: rows };
    },
  };
}

export function doneManyTool(deps: BatchDeps) {
  return {
    name: "done_many",
    ability: "answer" as const,
    switch: "batch" as const,
    description: `Got it or Done on several notes in one call, each as done presses it. Use it instead of done in a loop. Takes up to ${BATCH_MAX} entries of { card, version, words? } with the version card gave. The notes are pressed one after another and each answers on its own: { card, done: "yes", now }, or { card, done: "no", error } with now, the card as it stands, when it was redrawn or closed since you read it. A note that fails never stops the rest.`,
    input: z.strictObject({
      cards: z
        .array(
          z.strictObject({
            card: id,
            version: z.string().min(1).max(256),
            words: z.string().max(20_000).optional(),
          }),
        )
        .min(1)
        .max(BATCH_MAX),
    }),
    run: async (input: { cards: DoneEntry[] }, caller: { service: string }) => {
      const rows: Record<string, unknown>[] = [];
      for (const one of input.cards) {
        try {
          rows.push(await deps.doneOne(one, caller.service));
        } catch (error) {
          const refused = refusal(error);
          rows.push({ card: one.card, done: "no", ...refused });
        }
      }
      return { cards: rows };
    },
  };
}
