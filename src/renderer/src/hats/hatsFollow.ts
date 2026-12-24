import type { PlacedHat } from "./hatAllocator";

/**
 * A hat follows its word between scans (docs/hats.md, "Following a scroll").
 * The overlay draws every hat at a window point measured when its word was
 * scanned, and a scan comes only a moment after a scroll, so on its own a hat
 * would stay at that point while the words scroll under it. Each hat is pinned
 * to what its word moves with - the element its text is in, a text box or a
 * card's frame - together with that element's own scroll, and on each scroll
 * the overlay moves it by how far that moved since the measure, before the
 * next scan.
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
  /** The elements that cut what shows of the word, the element itself included when it clips. */
  clips: Element[];
};

const pins = new WeakMap<PlacedHat, Pin>();

/** Where a hat is drawn now, against where it was measured, and whether its word still shows. */
export type HatShift = { x: number; y: number; shown: boolean };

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

function clipsOf(element: Element, memo: Map<Element, Element[]>): Element[] {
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

/**
 * Pins hats to what their words move with. The pins must be taken in the same
 * task as the hats' measure, since a scroll between the two would be counted
 * in neither. Keep one pinner per round, so the clipping boxes above each
 * element are read once.
 */
export function hatPinner(): (hat: PlacedHat, element: Element) => void {
  const memo = new Map<Element, Element[]>();
  return (hat, element) => {
    const target = boxed(element);
    const box = target.getBoundingClientRect();
    // A text box and a frame cut their own words to their box whatever their overflow style says.
    const own =
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLInputElement ||
      target instanceof HTMLIFrameElement;
    const above = clipsOf(target, memo);
    pins.set(hat, {
      element: target,
      left: box.left,
      top: box.top,
      scrollLeft: target.scrollLeft,
      scrollTop: target.scrollTop,
      clips: own && above[0] !== target ? [target, ...above] : above,
    });
  };
}

/**
 * How far each hat's word moved since its measure, read now. Boxes are read
 * once per element in a call, so read every drawn hat in one call. A hat with
 * no pin has no shift: it stays where it was drawn until the next scan. A hat
 * whose element left the page hides, since its word is gone: a long list
 * stops drawing rows far outside its box (docs/renderer.md, "Long lists").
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
    const x = box.left - pin.left - (pin.element.scrollLeft - pin.scrollLeft);
    const y = box.top - pin.top - (pin.element.scrollTop - pin.scrollTop);
    if (x === 0 && y === 0) return { x, y, shown: true };
    // A hat shows where its character's middle does, as the scan judges a character in view.
    const left = hat.x + x;
    const middle = hat.y + y + hat.fontPx / 2;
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
