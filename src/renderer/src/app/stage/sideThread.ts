import { maximizedPlacement } from "../../cards/cardGeometry";

/**
 * The room a maximized card must keep beside its thread column for the
 * thread to open before any message (Settings > Appearance > Chat beside wide
 * cards). A 1,192 px window at Size 100% with no panel docked keeps exactly
 * this beside the 360 px column.
 */
export const SIDE_THREAD_CARD_MIN = 800;

/**
 * Whether a maximized card keeps `SIDE_THREAD_CARD_MIN` beside its thread
 * column in a window of `windowWidth` with `railsWidth` of docked panels,
 * placed as `maximizedPlacement` places it: the docks count while they stay
 * and give their width back only as that placement does.
 */
export function sideThreadFits(windowWidth: number, railsWidth: number): boolean {
  const at = maximizedPlacement(windowWidth, railsWidth, true);
  return at.home === "beside" && at.card >= SIDE_THREAD_CARD_MIN;
}

/** What `sideThreadOpens` reads; the caller has ruled out a past card, a task browser's request and a crew column. */
export type SideThreadFacts = {
  /** Chat beside wide cards, in the look. */
  on: boolean;
  maximized: boolean;
  /** The card takes replies. */
  replyable: boolean;
  windowWidth: number;
  railsWidth: number;
};

/**
 * Whether a maximized card that takes replies opens its thread column before
 * any message. The messages and the captain's collapse decide the rest
 * (`entryView`).
 */
export function sideThreadOpens(facts: SideThreadFacts): boolean {
  return (
    facts.on &&
    facts.maximized &&
    facts.replyable &&
    sideThreadFits(facts.windowWidth, facts.railsWidth)
  );
}
