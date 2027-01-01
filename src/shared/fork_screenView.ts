import { z } from "zod";

/**
 * How a screen views the card in front and how a program asks it to
 * (docs/screens.md, "How a screen views its card"): its size, and what it
 * opened over the whole screen. How far down the card is, is its `place`
 * (./fork_screenMoves).
 */

/** The contract change that adds `view` to `inf:screens:shown` and to the `show` move (`src/shared/contract-changes/screen-view.md`). */
export const SCREEN_VIEW = "screen-view";

/** What a card can open over the whole screen; only a picture or a diagram has a number a program names. */
export const SCREEN_MEDIA = ["picture", "diagram", "recording", "log", "part", "file"] as const;
export type ScreenMedia = (typeof SCREEN_MEDIA)[number];

/** A picture's place among the card's pictures and diagrams in the order they are drawn, from 1. */
const pictureNumberSchema = z.number().int().min(1).max(10_000);

export const cardViewSchema = z.strictObject({
  maximized: z.boolean(),
  open: z
    .strictObject({
      kind: z.enum(SCREEN_MEDIA),
      number: pictureNumberSchema.optional(),
      of: pictureNumberSchema.optional(),
    })
    .nullable(),
});
export type CardView = z.infer<typeof cardViewSchema>;

/**
 * How a program asks a screen to view the card it shows; what it leaves out
 * stays as it is. `picture` opens that picture or diagram over the whole
 * screen, and null closes whatever is open there.
 */
export const cardViewAskShape = {
  maximized: z.boolean().optional(),
  picture: pictureNumberSchema.nullable().optional(),
};
export type CardViewAsk = { maximized?: boolean; picture?: number | null };

/** The view an ask names, or null when it names none. */
export function viewAsked(asked: {
  maximized?: boolean | undefined;
  picture?: number | null | undefined;
}): CardViewAsk | null {
  const view: CardViewAsk = {
    ...(asked.maximized !== undefined ? { maximized: asked.maximized } : {}),
    ...(asked.picture !== undefined ? { picture: asked.picture } : {}),
  };
  return Object.keys(view).length > 0 ? view : null;
}

/** Whether a card viewed as `view` is as `ask` asks. */
export function viewsAs(view: CardView, ask: CardViewAsk): boolean {
  return (
    (ask.maximized === undefined || view.maximized === ask.maximized) &&
    (ask.picture === undefined ||
      (ask.picture === null ? view.open === null : view.open?.number === ask.picture))
  );
}
