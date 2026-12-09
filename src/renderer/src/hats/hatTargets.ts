import { HAT_SCAN_LIMIT, type HatAnchor, hatTokens } from "@shared/hats";

/**
 * The words the window shows, measured for the overlay (docs/hats.md, "What
 * wears a hat"). A word is a token of a text node or of a text box's value,
 * kept only while it sits inside the window. Each anchor remembers how to be
 * taken, so an action never searches again.
 */
export type HatTarget = {
  anchor: HatAnchor;
  word: string;
  fontPx: number;
  /** The text box the word is in, or null for read-only text. */
  field: HTMLTextAreaElement | HTMLInputElement | null;
  /** The word's character range in its text node or its field's value. */
  start: number;
  end: number;
  node: Text | null;
  /** The element the word sits in, which `follow` looks in for a link or a button. */
  element: Element | null;
  /** Where the word's box is, for the flash. */
  box: { left: number; top: number; width: number; height: number };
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

function hitsWord(element: Element, x: number, y: number): boolean {
  const hit = document.elementFromPoint(x, y);
  return hit !== null && (element.contains(hit) || hit.contains(element));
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

function charsOf(
  range: Range,
  node: Node,
  text: string,
  from: number,
  to: number,
  fieldClip: DOMRect | null,
  yShift: number,
) {
  const chars: HatAnchor["chars"][number][] = [];
  for (let at = from; at < to && chars.length < 6; at += 1) {
    range.setStart(node, at);
    range.setEnd(node, at + 1);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    const top = rect.top + yShift;
    const x = rect.left + rect.width / 2;
    if (fieldClip && (top < fieldClip.top || top > fieldClip.bottom || x > fieldClip.right))
      continue;
    chars.push({ char: text.charAt(at), x, y: top });
  }
  return chars;
}

/** The mirror that lays a text box's value out as a page would, to measure its words. */
function mirrorOf(field: HTMLTextAreaElement | HTMLInputElement): HTMLDivElement {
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
  mirror.style.width = `${rect.width}px`;
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.whiteSpace = field instanceof HTMLTextAreaElement ? "pre-wrap" : "pre";
  mirror.style.overflowWrap = "break-word";
  mirror.setAttribute("data-hats-mirror", "");
  mirror.textContent = field.value;
  return mirror;
}

function fieldTargets(
  field: HTMLTextAreaElement | HTMLInputElement,
  out: HatTarget[],
  limit: number,
): void {
  if (!field.value || !visibleBox(field.getBoundingClientRect())) return;
  const mirror = mirrorOf(field);
  document.body.append(mirror);
  const node = mirror.firstChild as Text;
  const clip = field.getBoundingClientRect();
  const fontPx = Number.parseFloat(getComputedStyle(field).fontSize) || 14;
  const range = document.createRange();
  for (const token of hatTokens(field.value)) {
    if (out.length >= limit) break;
    const chars = charsOf(range, node, field.value, token.start, token.end, clip, -field.scrollTop);
    const first = chars[0];
    if (!first) continue;
    range.setStart(node, token.start);
    range.setEnd(node, token.end);
    const box = range.getBoundingClientRect();
    out.push({
      anchor: { id: `f${out.length}`, x: first.x, y: first.y, chars: chars.slice(0, 6) },
      word: field.value.slice(token.start, token.end),
      fontPx,
      field,
      start: token.start,
      end: token.end,
      node: null,
      element: field,
      box: { left: box.left, top: box.top - field.scrollTop, width: box.width, height: box.height },
    });
  }
  mirror.remove();
}

/** Every word in the window, in reading order: read-only text and the text boxes' own words. */
export function scanHatTargets(root: HTMLElement = document.body): HatTarget[] {
  const out: HatTarget[] = [];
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
  const fontSizes = new Map<Element, number>();
  const shown = new Map<Element, boolean>();
  for (
    let node = walker.nextNode();
    node && out.length < HAT_SCAN_LIMIT;
    node = walker.nextNode()
  ) {
    if (
      node instanceof HTMLTextAreaElement ||
      (node instanceof HTMLInputElement && node.type === "text")
    ) {
      if (seen(node, shown)) fieldTargets(node, out, HAT_SCAN_LIMIT);
      continue;
    }
    if (!(node instanceof Text) || !node.data.trim()) continue;
    const parent = node.parentElement;
    if (!parent || SKIPPED.has(parent.tagName.toUpperCase())) continue;
    range.selectNodeContents(node);
    if (!visibleBox(range.getBoundingClientRect())) continue;
    if (!seen(parent, shown)) continue;
    const style = getComputedStyle(parent);
    let fontPx = fontSizes.get(parent);
    if (fontPx === undefined) {
      fontPx = Number.parseFloat(style.fontSize) || 14;
      fontSizes.set(parent, fontPx);
    }
    for (const token of hatTokens(node.data)) {
      if (out.length >= HAT_SCAN_LIMIT) break;
      const chars = charsOf(range, node, node.data, token.start, token.end, null, 0).filter(
        (char) =>
          char.x >= 0 && char.x <= window.innerWidth && char.y >= 0 && char.y <= window.innerHeight,
      );
      const first = chars[0];
      if (!first || !hitsWord(parent, first.x, first.y + 2)) continue;
      range.setStart(node, token.start);
      range.setEnd(node, token.end);
      const box = range.getBoundingClientRect();
      out.push({
        anchor: { id: `t${out.length}`, x: first.x, y: first.y, chars: chars.slice(0, 6) },
        word: node.data.slice(token.start, token.end),
        fontPx,
        field: null,
        start: token.start,
        end: token.end,
        node,
        element: parent,
        box: { left: box.left, top: box.top, width: box.width, height: box.height },
      });
    }
  }
  return out;
}
