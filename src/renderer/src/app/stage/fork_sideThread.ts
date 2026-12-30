import { maximizedPlacement } from "../../cards/cardGeometry";
import type { ShellLayout } from "../shellLayout";

/**
 * The room a maximized card must keep beside its thread column for the
 * thread to open before any message (Settings > Appearance > Chat beside wide
 * cards). A 1,192 px window at Size 100% with no panel docked keeps exactly
 * this beside the 360 px column.
 */
export const SIDE_THREAD_CARD_MIN = 800;

/**
 * Whether a maximized card keeps `SIDE_THREAD_CARD_MIN` beside its thread
 * column in a window of `windowWidth` with `panelsWidth` of docked panels,
 * placed as `maximizedPlacement` places it: the docks count while they stay
 * and give their width back only as that placement does. The width is the
 * layout's `panelsWidth`, the one `entryView` hands that placement, which
 * leaves out the create-your-own-panel slot a maximized view covers.
 */
export function sideThreadFits(windowWidth: number, panelsWidth: number): boolean {
  const at = maximizedPlacement(windowWidth, panelsWidth, true);
  return at.home === "beside" && at.card >= SIDE_THREAD_CARD_MIN;
}

/**
 * What `sideThreadOpens` reads. A task browser's request and a crew column
 * never read its answer: `entryView` returns their placement first.
 */
export type SideThreadFacts = {
  /** Chat beside wide cards, in the look. */
  on: boolean;
  maximized: boolean;
  /** The card takes replies. */
  replyable: boolean;
  /** A Chat-first card opens its own thread. */
  chatFirst: boolean;
  /** A past card's thread is read-only and always beside it. */
  past: boolean;
  /** The card's thread has no line yet; a card with messages keeps today's thread. */
  empty: boolean;
  layout: Pick<ShellLayout, "windowWidth" | "panelsWidth">;
};

/**
 * Whether a maximized card that takes replies opens its thread column before
 * any message, and only until the first line. The messages and the captain's collapse decide the rest
 * (`entryView`).
 */
export function sideThreadOpens(facts: SideThreadFacts): boolean {
  return (
    facts.on &&
    facts.maximized &&
    facts.replyable &&
    !facts.chatFirst &&
    !facts.past &&
    facts.empty &&
    sideThreadFits(facts.layout.windowWidth, facts.layout.panelsWidth)
  );
}
