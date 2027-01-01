import { placeWritten } from "../app/stage/fork_readingRoom";
import { onFramePress } from "../plugins/frames/fork_framePress";

/**
 * The point a program scrolled the front card or record to, kept while its
 * words reflow (docs/screens.md, "Scroll"). A card's frame draws again at a
 * new width, cuts its columns and says its height over the moments after a
 * change of size, and each moves the words under a place worked out once.
 */

/** Past the 1.5 seconds a frame goes on saying where the part it keeps now starts (`magazine.until`). */
const HOLD_MS = 2_000;
/** A scroll this close to where the hold left it is that scroll coming to rest. */
const NEAR_PX = 2;
const PERSONS = ["wheel", "pointerdown", "touchstart", "keydown"] as const;

type Held = { scroller: HTMLElement; keep: () => Promise<void>; release: () => void };
let held: Held | null = null;

export function releaseHeldPoint(): void {
  held?.release();
}

/**
 * Puts the point held in `scroller` back once its words moved; false when none
 * is held there, so the part the frame kept is the place (`keepMagazinePlace`).
 */
export function keepHeldPoint(scroller: HTMLElement): boolean {
  if (held?.scroller !== scroller) return false;
  void held.keep();
  return true;
}

/**
 * Keeps `scroller` where `find` says the point is now, each time its words
 * move, until the person scrolls, presses or types, or the hold runs out.
 * `find` answers null while the point has no place to go to. Resolves once the
 * point is first back in place, since the scroll there may itself have moved it
 * by taking the bars around the card away.
 */
export function holdPoint(
  scroller: HTMLElement,
  find: () => Promise<number | null>,
): Promise<void> {
  releaseHeldPoint();
  const sizeOf = () => `${scroller.clientHeight}/${scroller.scrollHeight}`;
  let size = sizeOf();
  let at = scroller.scrollTop;
  let finding = false;
  let again = false;
  const keep = async () => {
    again = true;
    if (finding) return;
    finding = true;
    while (again && held === mine) {
      again = false;
      const top = await find();
      if (held !== mine) break;
      if (top !== null && Math.abs(scroller.scrollTop - top) > 1) {
        scroller.scrollTop = top;
        placeWritten(scroller);
      }
      at = scroller.scrollTop;
      size = sizeOf();
    }
    finding = false;
  };
  const release = () => {
    if (held !== mine) return;
    held = null;
    sizes.disconnect();
    clearTimeout(timer);
    for (const name of PERSONS) window.removeEventListener(name, pressed, true);
    scroller.removeEventListener("scroll", scrolled);
    stopFrame();
  };
  const pressed = (event: Event) => {
    if (event.isTrusted) release();
  };
  // A wheel over the card's frame reaches this document only as the scroll it makes.
  const scrolled = () => {
    if (sizeOf() === size && Math.abs(scroller.scrollTop - at) > NEAR_PX) release();
  };
  const sizes = new ResizeObserver(() => {
    if (sizeOf() !== size) void keep();
  });
  sizes.observe(scroller);
  for (const content of scroller.children) sizes.observe(content);
  const timer = setTimeout(release, HOLD_MS);
  for (const name of PERSONS) window.addEventListener(name, pressed, true);
  scroller.addEventListener("scroll", scrolled);
  const stopFrame = onFramePress(release);
  const mine: Held = { scroller, keep, release };
  held = mine;
  return keep();
}
