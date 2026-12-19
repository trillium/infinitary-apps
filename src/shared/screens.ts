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

/** A screen's own id, made by the window or phone when it starts and kept for that screen only. */
export const screenIdSchema = z.string().min(1).max(64);

const cardIdSchema = z.string().min(1).max(256);
const actionIdSchema = z.string().min(1).max(256);

/**
 * What a screen shows in front (`inf:screens:shown`): the open card it
 * draws in front, or null when it draws none, and whether the screen itself
 * is on view - a window in front and not hidden, a phone app in the
 * foreground. A screen says it again each time either changes and at each
 * welcome. `closed` is a window's goodbye, which the app it runs in says for
 * it over the connection it reported on when the window closes, loads
 * another page or starts over on another first mate, since every window of
 * one app shares that connection; the first mate then drops the screen.
 */
export const screenShownSchema = z.strictObject({
  screen: screenIdSchema,
  card: cardIdSchema.nullable(),
  visible: z.boolean(),
  closed: z.literal(true).optional(),
});
export type ScreenShown = z.infer<typeof screenShownSchema>;

/**
 * What a program asks of the screens (`inf:screens:show`), a `live` frame
 * each screen reads for itself: with `screen`, that screen brings `card` to
 * its front; with `press`, every screen that shows `card` draws that button
 * pressed until the card leaves; with `release`, the press did not go
 * through and those screens draw the button as before.
 */
export const screenShowSchema = z.strictObject({
  card: cardIdSchema,
  screen: screenIdSchema.optional(),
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
