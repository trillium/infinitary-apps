import { type Carrier, scrollMovesTracks } from "./fork_hatTracks";
import type { PlacedHat } from "./hatAllocator";

/**
 * A hat follows its word between scans (docs/hats.md, "Following a scroll").
 * Each hat is pinned, when it is measured, to what its word moves with: the
 * element its text is in, a text box or a card's frame, and the scrollers
 * that carry it. The browser moves a hat with those scrollers itself
 * (fork_hatTracks.ts); what else moved the word since the measure is read
 * here, for the overlay to add.
 */

type Pin = {
  /** What the word moves with: a box that moves rigidly with the word's text when anything around it scrolls. */
  element: Element;
  /** The element's box when the hat was measured. */
  left: number;
  top: number;
  /** The element's own scroll when the hat was measured: a box that scrolls its own text, such as a text box, moves its words inside a box that stays put. */
  scrollLeft: number;
  scrollTop: number;
  /** The scrollers that carry the word, outermost first, the element itself included when it scrolls its own text. */
  carriers: readonly Carrier[];
  /** The elements that cut what shows of the word, the element itself included when it clips. */
  clips: readonly Element[];
};

const pins = new WeakMap<PlacedHat, Pin>();

/** What moved a hat's word since its measure beyond its carriers' scroll, and whether the word still shows. */
export type HatShift = { x: number; y: number; shown: boolean };

/** Below this, a difference between a box and a scroll is rounding, not a move. */
const MOVED_PX = 1;

/**
 * The nearest element from `element` up that has a box: text in an element
 * with `display: contents` measures as an empty box at the corner, which
 * moves with nothing.
 */
function boxed(element: Element): Element {
  for (let at: Element | null = element; at; at = at.parentElement) {
    const box = at.getBoundingClientRect();
    if (box.width > 0 || box.height > 0) return at;
  }
  return element;
}

function clipsOf(element: Element, memo: Map<Element, readonly Element[]>): readonly Element[] {
  const known = memo.get(element);
  if (known) return known;
  const parent = element.parentElement;
  const above = parent ? clipsOf(parent, memo) : [];
  const style = getComputedStyle(element);
  const clips =
    style.overflowX !== "visible" || style.overflowY !== "visible" ? [element, ...above] : above;
  memo.set(element, clips);
  return clips;
}

const SCROLLS = /^(auto|scroll)$/;

/** Whether `element` scrolls its content by the pixels the window draws: a scaled scroller's scroll is in pixels of its own. */
function carries(element: Element, style: CSSStyleDeclaration): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    (SCROLLS.test(style.overflowX) || SCROLLS.test(style.overflowY)) &&
    Math.abs(element.getBoundingClientRect().width - element.offsetWidth) < MOVED_PX
  );
}

/** What places an element with `position: absolute`: no scroller between the two moves it. */
function placedBy(element: Element): Element | null {
  let at = element.parentElement;
  while (at && getComputedStyle(at).position === "static") at = at.parentElement;
  return at;
}

function carriersOf(element: Element, memo: Map<Element, readonly Carrier[]>): readonly Carrier[] {
  const known = memo.get(element);
  if (known) return known;
  // What scrolls the body scrolls the window, which has no box to be a track.
  if (element === document.body || element === document.documentElement) return [];
  const style = getComputedStyle(element);
  const { position } = style;
  const by =
    position === "fixed"
      ? null
      : position === "absolute"
        ? placedBy(element)
        : element.parentElement;
  let carriers = by ? carriersOf(by, memo) : [];
  // Text that sticks stays put while its scroller moves, so that one does not carry it.
  if (position === "sticky") carriers = carriers.slice(0, -1);
  if (carries(element, style))
    carriers = [
      ...carriers,
      { scroller: element, left: element.scrollLeft, top: element.scrollTop },
    ];
  memo.set(element, carriers);
  return carriers;
}

/**
 * Pins hats to what their words move with. The pins must be taken in the same
 * task as the hats' measure, since a scroll between the two would be counted
 * in neither. Keep one pinner per round, so the boxes above each element are
 * read once.
 */
export function hatPinner(): (hat: PlacedHat, element: Element) => void {
  const clipMemo = new Map<Element, readonly Element[]>();
  const carrierMemo = new Map<Element, readonly Carrier[]>();
  const carried = scrollMovesTracks();
  return (hat, element) => {
    const target = boxed(element);
    const box = target.getBoundingClientRect();
    // A text box and a frame cut their own words to their box whatever their overflow style says.
    const own =
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLInputElement ||
      target instanceof HTMLIFrameElement;
    const above = clipsOf(target, clipMemo);
    pins.set(hat, {
      element: target,
      left: box.left,
      top: box.top,
      scrollLeft: target.scrollLeft,
      scrollTop: target.scrollTop,
      carriers: carried ? carriersOf(target, carrierMemo) : [],
      clips: own && above[0] !== target ? [target, ...above] : above,
    });
  };
}

/** The scrollers that carry a hat's word, outermost first; none for a hat with no pin, or where the browser cannot move a track. */
export function carriersOfHat(hat: PlacedHat): readonly Carrier[] {
  return pins.get(hat)?.carriers ?? [];
}

/**
 * What moved each hat's word since its measure beyond its carriers' scroll,
 * read now: nothing for most, and for a header that started or stopped
 * sticking, a one-line box that scrolled its value or a row that grew, how
 * far. Boxes are read once per element in a call, so read every drawn hat in
 * one call. A hat with no pin has no shift: it stays where it was drawn until
 * the next scan. A hat whose element left the page hides, since its word is
 * gone: a long list stops drawing rows far outside its box (docs/renderer.md,
 * "Long lists").
 */
export function hatShifts(hats: readonly PlacedHat[]): (HatShift | null)[] {
  const boxes = new Map<Element, DOMRect>();
  const boxOf = (element: Element) => {
    let box = boxes.get(element);
    if (!box) {
      box = element.getBoundingClientRect();
      boxes.set(element, box);
    }
    return box;
  };
  return hats.map((hat) => {
    const pin = pins.get(hat);
    if (!pin) return null;
    if (!pin.element.isConnected) return { x: 0, y: 0, shown: false };
    const box = boxOf(pin.element);
    const moved = {
      x: box.left - pin.left - (pin.element.scrollLeft - pin.scrollLeft),
      y: box.top - pin.top - (pin.element.scrollTop - pin.scrollTop),
    };
    const beyond = { ...moved };
    for (const { scroller, left, top } of pin.carriers) {
      beyond.x += scroller.scrollLeft - left;
      beyond.y += scroller.scrollTop - top;
    }
    const x = Math.abs(beyond.x) < MOVED_PX ? 0 : beyond.x;
    const y = Math.abs(beyond.y) < MOVED_PX ? 0 : beyond.y;
    if (moved.x === 0 && moved.y === 0) return { x, y, shown: true };
    // A hat shows where its character's middle does, as the scan judges a character in view.
    const left = hat.x + moved.x;
    const middle = hat.y + moved.y + hat.fontPx / 2;
    const inWindow =
      left >= 0 && left <= window.innerWidth && middle >= 0 && middle <= window.innerHeight;
    const shown =
      inWindow &&
      pin.clips.every((clip) => {
        const cut = boxOf(clip);
        return left >= cut.left && left <= cut.right && middle >= cut.top && middle <= cut.bottom;
      });
    return { x, y, shown };
  });
}
