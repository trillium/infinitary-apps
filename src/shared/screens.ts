import { z } from "zod";
import { pinnedSchema, placeSchema } from "./fork_screenMoves";
import { cardViewSchema } from "./fork_screenView";

/**
 * The screens that show this first mate's cards (docs/screens.md): each
 * desktop window and each phone or iPad says which card it shows in front,
 * and a program the captain allowed reads that, brings a card to the front
 * of a screen and has its press played on every screen that shows the card.
 */

/** The contract change that adds screens (`src/shared/contract-changes/screens.md`). */
export const SCREENS = "screens";

/**
 * The contract change that adds the web view's pages as screens: the new
 * fields of `inf:screens:shown` (`src/shared/contract-changes/page-screens.md`).
 */
export const PAGE_SCREENS = "page-screens";

/** The start of a web view page's screen id; a window's is `window-`, and only a page may claim one of these. */
export const PAGE_SCREEN_PREFIX = "page-";

/** Whether an id is a web view page's. */
export function isPageScreenId(screen: string): boolean {
  return screen.startsWith(PAGE_SCREEN_PREFIX);
}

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
  /**
   * Only a web view page's report carries these, and only under a `page-` id
   * (`pageReport`): the app that serves the page stamps `reach` and
   * `computer` itself, since a page's own words about what it may do or
   * where it is are never taken.
   */
  kind: z.literal("browser").optional(),
  /** What the page may do: `watch` takes navigate and view moves alone, `full` the captain's every move. */
  reach: z.enum(["watch", "full"]).optional(),
  /** The computer the page's address belongs to, by the machine name Tailscale gives; absent for the first mate's own. */
  computer: z.string().min(1).max(128).optional(),
  /** The task record in front instead of a card, and which of the task's tabs shows. */
  record: z.strictObject({ task: cardIdSchema, tab: z.string().min(1).max(64) }).optional(),
  /** How far down the front card or record the view is (`screen-moves`); a screen that is not reading one sends none. */
  place: placeSchema.optional(),
  /** Who holds the front in place, until the person's own key, click or tap (`screen-moves`). */
  pinned: pinnedSchema.optional(),
  /** How the front card is viewed (`screen-view`); null while none is in front or it is not drawn yet. */
  view: cardViewSchema.nullable().optional(),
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

/** What the app that serves a web view page knows of the page's connection, which the page cannot say for itself. */
export type PageFacts = { reach: "watch" | "full"; computer?: string | undefined };

// i18n-exempt: errors for a caller that is not a page or not a window, never shown
export const PAGE_REPORT_WORDS = {
  notPageId: "A web view page reports only under a page- screen id.",
  windowClaim: "Only a web view page may use a page- screen id or say it is a browser.",
} as const;

/**
 * A web view page's report as the first mate keeps it: the page may name
 * only a `page-` id, and its reach and computer come from its connection
 * (`facts`), never from what it sent. A goodbye carries none of them.
 */
export function pageReport(shown: ScreenShown, facts: PageFacts): ScreenShown {
  if (!isPageScreenId(shown.screen)) throw new Error(PAGE_REPORT_WORDS.notPageId);
  const { computer: _asked, reach: _reach, ...rest } = shown;
  if (shown.closed) return { ...rest, screen: shown.screen, closed: true } as ScreenShown;
  return {
    ...rest,
    kind: "browser",
    reach: facts.reach,
    ...(facts.computer !== undefined ? { computer: facts.computer } : {}),
  };
}

/** A window's or phone's report: it may not claim a page's id or its fields. */
export function windowReport(shown: ScreenShown): ScreenShown {
  if (
    isPageScreenId(shown.screen) ||
    shown.kind !== undefined ||
    shown.reach !== undefined ||
    shown.computer !== undefined
  )
    throw new Error(PAGE_REPORT_WORDS.windowClaim);
  return shown;
}
