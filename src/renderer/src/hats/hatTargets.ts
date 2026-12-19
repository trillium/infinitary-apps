import { HAT_SCAN_LIMIT } from "@shared/hats";
import { CONTROLS } from "./doorPress";

/**
 * The window's text as a Cursorless document (docs/hats.md, "What wears a
 * hat"): each line of a text node or of a text box's value is one line of the
 * document, in reading order, and the part of it that shows is its visible
 * range. The engine allocates hats over that document; the measuring here
 * turns a hat's place in it back into a place in the window.
 */
export type HatLine = {
  text: string;
  /** Where the line starts in its node's or field's own text. */
  base: number;
  /** The text node the line is measured in: the page's own, or a mirror's for a text box. */
  node: Text;
  /** The text box the line is the value of, or null for read-only text. */
  field: HTMLTextAreaElement | HTMLInputElement | null;
  /** The element the line sits in, which `follow` looks in for a link or a button. */
  element: Element;
  fontPx: number;
  /** The characters that show, as offsets in the line; null when none does. */
  shown: { from: number; to: number } | null;
  top: number;
  left: number;
  /** A text box's scroll, which the mirror does not have. */
  yShift: number;
  clip: DOMRect | null;
};

export type HatScan = {
  lines: HatLine[];
  /** Removes the measuring mirrors; the scan's measuring is done before it runs. */
  release: () => void;
};

const SKIPPED = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEXTAREA",
  "INPUT",
  "SVG",
  "OPTION",
  "TITLE",
]);

/**
 * Whether text in this element can be seen: no ancestor takes it out of the
 * layout or fades it to nothing. A hit test on the word itself catches the
 * rest, text covered by another layer or clipped away.
 */
function seen(element: Element, memo: Map<Element, boolean>): boolean {
  const known = memo.get(element);
  if (known !== undefined) return known;
  const style = getComputedStyle(element);
  const parent = element.parentElement;
  const answer =
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    Number.parseFloat(style.opacity) > 0.05 &&
    (parent === null || seen(parent, memo));
  memo.set(element, answer);
  return answer;
}

/**
 * The box that clips this element's text: the intersection of every ancestor
 * that hides or scrolls its overflow, which is also what `text-overflow:
 * ellipsis` needs. Null when nothing clips it.
 */
function clipOf(element: Element, memo: Map<Element, DOMRect | null>): DOMRect | null {
  const known = memo.get(element);
  if (known !== undefined) return known;
  const parent = element.parentElement;
  const above = parent ? clipOf(parent, memo) : null;
  const style = getComputedStyle(element);
  let clip = above;
  if (style.overflowX !== "visible" || style.overflowY !== "visible") {
    const box = element.getBoundingClientRect();
    if (!above) clip = box;
    else {
      const left = Math.max(above.left, box.left);
      const top = Math.max(above.top, box.top);
      clip = new DOMRect(
        left,
        top,
        Math.max(0, Math.min(above.right, box.right) - left),
        Math.max(0, Math.min(above.bottom, box.bottom) - top),
      );
    }
  }
  memo.set(element, clip);
  return clip;
}

/**
 * Whether the word at this point shows. A hit on another part of the word's
 * own control counts: a theme tile lays its unseen radio over its name, and
 * the name still shows.
 */
function hitsWord(element: Element, x: number, y: number): boolean {
  const hit = document.elementFromPoint(x, y);
  if (hit === null) return false;
  if (element.contains(hit) || hit.contains(element)) return true;
  return element.closest(CONTROLS)?.contains(hit) === true;
}

/**
 * Whether words in this element wear hats. In a region marked
 * `data-hats-only-controls`, such as Settings, only a control's words do:
 * a static label there gives a hat nothing to do, while a card is read and
 * annotated word by word, so everywhere else every word wears one.
 */
function wearsHats(element: Element): boolean {
  const region = element.closest("[data-hats-only-controls]");
  if (region === null) return true;
  const control = element.closest(CONTROLS);
  return control !== null && region.contains(control);
}

function visibleBox(rect: DOMRect): boolean {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < window.innerHeight &&
    rect.left < window.innerWidth
  );
}

/** The mirror that lays a text box's value out as a page would, to measure its words. */
export function mirrorOf(field: HTMLTextAreaElement | HTMLInputElement): HTMLDivElement {
  const style = getComputedStyle(field);
  const rect = field.getBoundingClientRect();
  const mirror = document.createElement("div");
  for (const property of [
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "letterSpacing",
    "lineHeight",
    "textTransform",
    "textIndent",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "borderTopWidth",
    "borderRightWidth",
    "borderBottomWidth",
    "borderLeftWidth",
    "boxSizing",
    "tabSize",
  ] as const)
    mirror.style[property] = style[property];
  mirror.style.position = "fixed";
  mirror.style.left = `${rect.left}px`;
  mirror.style.top = `${rect.top}px`;
  // The box's text area: a scrollbar takes width from it, and the mirror has none.
  const borders =
    Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.borderRightWidth);
  mirror.style.boxSizing = "border-box";
  mirror.style.width = `${field.clientWidth + (Number.isFinite(borders) ? borders : 0)}px`;
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.whiteSpace = field instanceof HTMLTextAreaElement ? "pre-wrap" : "pre";
  mirror.style.overflowWrap = "break-word";
  mirror.setAttribute("data-hats-mirror", "");
  mirror.textContent = field.value;
  return mirror;
}

function pointFits(x: number, y: number, clip: DOMRect | null, yShift: number): boolean {
  const top = y + yShift;
  if (clip && (top < clip.top || top > clip.bottom || x < clip.left || x > clip.right))
    return false;
  return x >= 0 && x <= window.innerWidth && top >= 0 && top <= window.innerHeight;
}

/** The first and last characters of a line that show, measured only when the line is not whole in view. */
function shownSpan(
  range: Range,
  node: Text,
  base: number,
  length: number,
  clip: DOMRect | null,
  yShift: number,
): { from: number; to: number } | null {
  let from = -1;
  let to = -1;
  for (let at = 0; at < length; at += 1) {
    range.setStart(node, base + at);
    range.setEnd(node, base + at + 1);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    if (!pointFits(rect.left + rect.width / 2, rect.top + rect.height / 2, clip, yShift)) continue;
    if (from < 0) from = at;
    to = at + 1;
  }
  return from < 0 ? null : { from, to };
}

function wholeInView(rect: DOMRect, clip: DOMRect | null): boolean {
  const inside =
    rect.left >= 0 &&
    rect.top >= 0 &&
    rect.right <= window.innerWidth &&
    rect.bottom <= window.innerHeight;
  return (
    inside &&
    (!clip ||
      (rect.left >= clip.left &&
        rect.right <= clip.right &&
        rect.top >= clip.top &&
        rect.bottom <= clip.bottom))
  );
}

/** Adds the lines of one text node or one text box value; text that is hidden or covered adds none. */
function addLines(
  out: HatLine[],
  range: Range,
  node: Text,
  text: string,
  field: HatLine["field"],
  element: Element,
  fontPx: () => number,
  clip: DOMRect | null,
  yShift: number,
): void {
  let base = 0;
  for (const lineText of text.split("\n")) {
    const start = base;
    base += lineText.length + 1;
    if (!lineText.trim() || out.length >= HAT_SCAN_LIMIT) continue;
    range.setStart(node, start);
    range.setEnd(node, start + lineText.length);
    const rect = range.getBoundingClientRect();
    if (!visibleBox(new DOMRect(rect.left, rect.top + yShift, rect.width, rect.height))) continue;
    const whole = wholeInView(
      new DOMRect(rect.left, rect.top + yShift, rect.width, rect.height),
      clip,
    );
    const shown = whole
      ? { from: 0, to: lineText.length }
      : shownSpan(range, node, start, lineText.length, clip, yShift);
    if (!shown) continue;
    range.setStart(node, start + shown.from);
    range.setEnd(node, start + shown.from + 1);
    const first = range.getBoundingClientRect();
    if (!hitsWord(element, first.left + first.width / 2, first.top + yShift + first.height / 2))
      continue;
    out.push({
      text: lineText,
      base: start,
      node,
      field,
      element,
      fontPx: fontPx(),
      shown,
      top: first.top + yShift,
      left: first.left,
      yShift,
      clip,
    });
  }
}

/** Every line of text in the window, in reading order, with the text boxes' own values. */
export function scanHatLines(root: HTMLElement = document.body): HatScan {
  const out: HatLine[] = [];
  const mirrors: HTMLElement[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      if (node instanceof Element) {
        if (node.hasAttribute("data-hats-overlay") || node.hasAttribute("data-hats-mirror"))
          return NodeFilter.FILTER_REJECT;
        if (SKIPPED.has(node.tagName.toUpperCase()) && !(node instanceof SVGElement))
          return NodeFilter.FILTER_ACCEPT;
        return node instanceof HTMLElement && node.hidden
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const range = document.createRange();
  const shown = new Map<Element, boolean>();
  const clips = new Map<Element, DOMRect | null>();
  for (
    let node = walker.nextNode();
    node && out.length < HAT_SCAN_LIMIT;
    node = walker.nextNode()
  ) {
    if (
      node instanceof HTMLTextAreaElement ||
      (node instanceof HTMLInputElement && node.type === "text")
    ) {
      if (!node.value || !visibleBox(node.getBoundingClientRect()) || !seen(node, shown)) continue;
      const mirror = mirrorOf(node);
      document.body.append(mirror);
      mirrors.push(mirror);
      addLines(
        out,
        range,
        mirror.firstChild as Text,
        node.value,
        node,
        node,
        () => Number.parseFloat(getComputedStyle(node).fontSize) || 14,
        node.getBoundingClientRect(),
        -node.scrollTop,
      );
      continue;
    }
    if (!(node instanceof Text) || !node.data.trim()) continue;
    const parent = node.parentElement;
    if (!parent || SKIPPED.has(parent.tagName.toUpperCase()) || !wearsHats(parent)) continue;
    // A text node whose element is out of view adds no line, so the long thread
    // above the screen costs one box per element, not a measure per line.
    if (!visibleBox(parent.getBoundingClientRect()) || !seen(parent, shown)) continue;
    addLines(
      out,
      range,
      node,
      node.data,
      null,
      parent,
      () => Number.parseFloat(getComputedStyle(parent).fontSize) || 14,
      clipOf(parent, clips),
      0,
    );
  }
  out.sort((left, right) => left.top - right.top || left.left - right.left);
  return {
    lines: out,
    release: () => {
      for (const mirror of mirrors) mirror.remove();
    },
  };
}
