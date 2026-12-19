import { z } from "zod";

/**
 * The screens that show this first mate's cards (docs/screens.md): each
 * desktop window and each phone or iPad says which card it shows in front,
 * and a program the captain allowed reads that, brings a card to the front
 * of a screen and has its press played on every screen that shows the card.
 */

/** The contract change that adds screens (`src/shared/contract-changes/screens.md`). */
export const SCREENS = "screens";

/**
 * The contract change that lets the core ask a window for a picture of one
 * of its screens (`src/shared/contract-changes/screen-pictures.md`).
 */
export const SCREEN_PICTURES = "screen-pictures";

/**
 * The longer side of a screen's picture at most, in pixels: a window drawn
 * larger, such as at twice its size on a Retina display, is scaled down to
 * it, so a model reads the picture whole without scaling it again.
 */
export const SCREEN_PICTURE_LONGEST = 1600;

/** The contract change that adds how a screen's card is viewed (`src/shared/contract-changes/screen-view.md`). */
export const SCREEN_VIEW = "screen-view";

/** A screen's own id, made by the window or phone when it starts and kept for that screen only. */
export const screenIdSchema = z.string().min(1).max(64);

const cardIdSchema = z.string().min(1).max(256);
const actionIdSchema = z.string().min(1).max(256);

/** What a card can open over the whole screen; only a picture or a diagram has a number a program names. */
export const SCREEN_MEDIA = ["picture", "diagram", "recording", "log", "part", "file"] as const;
export type ScreenMedia = (typeof SCREEN_MEDIA)[number];

/** A picture's place among the card's pictures and diagrams in the order they are drawn, from 1. */
const pictureNumberSchema = z.number().int().min(1).max(10_000);

/**
 * How a screen views the card in front: whether the card is drawn
 * maximized, how far down it is scrolled (0 its top, 1 its end, null when it
 * fits whole) and what it opened over the whole screen.
 */
export const cardViewSchema = z.strictObject({
  maximized: z.boolean(),
  scroll: z.number().min(0).max(1).nullable(),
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
 * How a program asks a screen to view the card it names; what it leaves out
 * stays as it is. `picture` opens that picture or diagram over the whole
 * screen, and null closes whatever is open there.
 */
export const cardViewAskSchema = z.strictObject({
  maximized: z.boolean().optional(),
  scroll: z.number().min(0).max(1).optional(),
  picture: pictureNumberSchema.nullable().optional(),
});
export type CardViewAsk = z.infer<typeof cardViewAskSchema>;

/** A screen's own steps of a scroll place: a place this near the one asked is that place. */
export const SCROLL_NEAR = 0.02;

/** A scroll place as screens say it: 0 to 1 in hundredths, null when nothing is left to scroll. */
export function scrollPlace(top: number, room: number): number | null {
  if (room < 1) return null;
  return Math.round(Math.min(1, Math.max(0, top / room)) * 100) / 100;
}

/** Whether a card viewed as `view` is as `ask` asks. A card that fits whole is at every place. */
export function viewsAs(view: CardView, ask: CardViewAsk): boolean {
  const { open, scroll } = view;
  return (
    (ask.maximized === undefined || view.maximized === ask.maximized) &&
    (ask.scroll === undefined ||
      scroll === null ||
      Math.abs(scroll - ask.scroll) <= SCROLL_NEAR + 1e-9) &&
    (ask.picture === undefined ||
      (ask.picture === null ? open === null : open?.number === ask.picture))
  );
}

/**
 * What a screen shows in front (`inf:screens:shown`): the open card it
 * draws in front, or null when it draws none, and whether the screen itself
 * is on view - a window in front and not hidden, a phone app in the
 * foreground. `view` is how that card is viewed, null when none is in
 * front or the card is not drawn yet, and absent from a screen built before
 * `screen-view`. A screen says it again each time any of them changes and at
 * each welcome. `closed` is a window's goodbye, which the app it runs in says
 * for it over the connection it reported on when the window closes, loads
 * another page or starts over on another first mate, since every window of
 * one app shares that connection; the first mate then drops the screen.
 */
export const screenShownSchema = z.strictObject({
  screen: screenIdSchema,
  card: cardIdSchema.nullable(),
  visible: z.boolean(),
  view: cardViewSchema.nullable().optional(),
  closed: z.literal(true).optional(),
});
export type ScreenShown = z.infer<typeof screenShownSchema>;

/**
 * What a program asks of the screens (`inf:screens:show`), a `live` frame
 * each screen reads for itself: with `screen`, that screen brings `card` to
 * its front and, with `view`, views it that way; with `press`, every screen
 * that shows `card` draws that button pressed until the card leaves; with
 * `release`, the press did not go through and those screens draw the button
 * as before.
 */
export const screenShowSchema = z.strictObject({
  card: cardIdSchema,
  screen: screenIdSchema.optional(),
  view: cardViewAskSchema.optional(),
  press: actionIdSchema.optional(),
  release: actionIdSchema.optional(),
});
export type ScreenShow = z.infer<typeof screenShowSchema>;

/**
 * How long a program's press is drawn on the screens that show its card
 * before the press is sent, in milliseconds: `--dur-slow`, the length of
 * the pressed button's one pass (design skill Button, "A program's press"),
 * so the card leaves after the press is seen.
 */
export const PRESS_SHOWN_MS = 700;

/**
 * The home's switch over what connected programs do with the screens
 * (docs/screens.md, "The switch"): on until the person turns it off.
 */
export const screensSwitchSchema = z.strictObject({ on: z.boolean() });
export type ScreensSwitch = z.infer<typeof screensSwitchSchema>;
