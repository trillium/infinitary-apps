import { type CodeLanguageId, codeLanguageOf } from "@shared/codeLanguages";
import { type EmptyBoxKind, type EmptyBoxMode, HAT_SCAN_LIMIT, type NoHintBox } from "@shared/hats";
import { CONTROLS } from "./doorPress";
import { emptyBoxLabel, firstWord, isEntryBox, isSecretBox } from "./fork_emptyBoxes";

/**
 * The window's text as a Cursorless document (docs/hats.md, "What wears a
 * hat"): a line is the unit Annotate lights, a paragraph, a bullet or a table
 * row, across the bold words and links inside it; a text box's value and a
 * preformatted block are cut at their newlines. The lines come in reading
 * order (`inReadingOrder`), and the part of each that shows is its visible
 * range. The engine allocates hats over that document; the measuring here
 * turns a hat's place in it back into a place in the window. A card's page is
 * another document, read by its own bridge (`hatFrames.ts`); keep its
 * grouping, `FRAME_HATS_SCRIPT`, and this one together.
 */
type Field = HTMLTextAreaElement | HTMLInputElement;

/** A run of one line's text that lives in one text node: where it sits in the line and in the node. */
export type HatSegment = {
  node: Text;
  /** Where the piece starts in the line's text. */
  at: number;
  /** The piece's characters in its node, `from` to `to`. */
  from: number;
  to: number;
  element: Element;
  /** The box that clips the piece's words: an ancestor that hides or scrolls its overflow. */
  clip: DOMRect | null;
};

/** The line of a card's page that a hat sits in, read by its bridge. */
export type HatFrameLine = {
  frame: HTMLIFrameElement;
  /** The read the line is of, which a place and an act name. */
  seq: number;
  /** The line's index in that read. */
  index: number;
  /** The frame's scale in the window, which maps the page's pixels to the window's. */
  scale: number;
  /** Where the page's cursor sits in this line, when it does (`hats-lines`). */
  cursor?: number;
};

/** The block of code a line belongs to, whose words are one file of their own (docs/hats.md, "Code scopes"). */
export type HatCode = {
  /** Stays with the block while the page changes, and is the same object for each of its lines. */
  block: object;
  /** The language the window parses the block in; null for a block that names none, which is plain text. */
  language: CodeLanguageId | null;
};

/**
 * What an empty text box's line is: its hint, its name or its tag
 * (docs/hats.md, "Empty boxes"). The line's words are never the box's text:
 * they name the box, and the hat's token is the box's empty spot.
 */
export type EmptyBoxLine = {
  kind: EmptyBoxKind;
  /** A secret box, read for nothing but its cursor: it is never read, copied or written. */
  secret: boolean;
  /** The width the label may fill, and its line's height, for the overlay to draw a name or tag in the box. */
  width: number;
  height: number;
  /** The box's own font family, so the name sits in the letters the hat was measured over; a card's box leaves it to the overlay's. */
  fontFamily?: string;
};

export type HatLine = {
  text: string;
  /**
   * The block of code the line is a line of: in the window, any `pre` and the added and unchanged rows of an Edit diff
   * whose path names a language; in a card's page, only a block that names a language, the one kind its bridge reads.
   */
  code?: HatCode | null;
  /** What keeps the line's hats on its words as the page changes (`slotFor`): a box, an element or the frame's own number. */
  owner: object;
  /** The owner's whole text, and where the line starts in it. */
  ownerText: string;
  ownerBase: number;
  /** The pieces of the line in the window's own document; empty for a frame's line. */
  segments: HatSegment[];
  /** The text box the line is the value of, or null for read-only text. A frame's line says 1 if it can be written. */
  field: Field | null;
  /** The card page the line is read from, or null for the window's own text. */
  inFrame: (HatFrameLine & { writable: 0 | 1 | 2 }) | null;
  fontPx: number;
  /** The characters that show, as offsets in the line; null when none does. */
  shown: { from: number; to: number } | null;
  top: number;
  left: number;
  /** Set when the line names an empty text box instead of holding words. */
  empty?: EmptyBoxLine;
};

export type HatScan = {
  lines: HatLine[];
  /** Removes the measuring mirrors; the scan's measuring is done before it runs. */
  release: () => void;
};

/** The node and offset a line's character is at, for a selection or a measure; `end` takes the piece a word ends in. */
export function pointIn(
  line: HatLine,
  offset: number,
  edge: "start" | "end",
): { node: Text; offset: number; element: Element } | null {
  for (const piece of line.segments) {
    const length = piece.to - piece.from;
    const inside =
      edge === "start"
        ? offset >= piece.at && offset < piece.at + length
        : offset > piece.at && offset <= piece.at + length;
    if (inside)
      return { node: piece.node, offset: piece.from + offset - piece.at, element: piece.element };
  }
  return null;
}

/** The place in a line's text a node and offset of the page are at, or null when the line has no such piece. */
export function offsetIn(line: HatLine, node: Node, offset: number): number | null {
  for (const piece of line.segments)
    if (piece.node === node && offset >= piece.from && offset <= piece.to)
      return piece.at + offset - piece.from;
  return null;
}

/** Whether the line's words are no longer what the page holds, because a piece was removed or relabelled in place. */
export function lineMoved(line: HatLine): boolean {
  return !line.segments.every((piece) => {
    if (!piece.node.isConnected) return false;
    const live = piece.node.data.slice(piece.from, piece.to);
    return live.replace(/\n/g, " ") === line.text.slice(piece.at, piece.at + piece.to - piece.from);
  });
}

/** The first or last place a line's characters can be selected at: its start, or its end. */
export function edgeIn(
  line: HatLine,
  edge: "start" | "end",
): { node: Text; offset: number } | null {
  const piece = edge === "start" ? line.segments[0] : line.segments[line.segments.length - 1];
  if (!piece) return null;
  return { node: piece.node, offset: edge === "start" ? piece.from : piece.to };
}

/** The element the character at `offset` is in. */
export function elementAt(line: HatLine, offset: number): Element | null {
  return pointIn(line, offset, "start")?.element ?? null;
}

const owners = new WeakMap<Element, Map<number, object>>();

/** One stable object for an element's lines starting at `base`, which the allocator keys a line's slots by. */
function ownerOf(element: Element, base: number): object {
  let bases = owners.get(element);
  if (!bases) {
    bases = new Map();
    owners.set(element, bases);
  }
  let owner = bases.get(base);
  if (!owner) {
    owner = {};
    bases.set(base, owner);
  }
  return owner;
}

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
 * Words that never wear a hat (docs/hats.md, "Where hats are left out"). A
 * card's first four choices carry `data-card-choice`, the index ⌘1 to ⌘4
 * press by, so a hat over them only repeats a command; a fifth or later
 * choice has no such key and no mark, so it keeps its hats. The Working
 * words say the first mate, a call or a crewmate is busy, which nothing acts on;
 * a pressed button reads Working… while its press is in flight, and Button marks
 * only that state both busy and disabled, so the hat could press nothing.
 */
const BARE_WORDS = [
  "[data-card-choice]",
  '[data-last-turn-bubble="firstmate"][data-state="working"]',
  '[data-conversation-words][data-state="working"]',
  '[data-call-chip="working"] .call-words',
  '[data-crew-state-word="working"]',
  'button[aria-busy="true"]:disabled',
].join(", ");

/**
 * Whether words in this element wear hats. In a region marked
 * `data-hats-only-controls`, such as Settings, only a control's words do:
 * a static label there gives a hat nothing to do, while a card is read and
 * annotated word by word, so everywhere else every word wears one, except
 * the `BARE_WORDS`.
 */
function wearsHats(element: Element): boolean {
  if (element.closest(BARE_WORDS) !== null) return false;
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

/**
 * The part of a text box its words show in. Chromium cuts a one-line box's
 * words off inside its padding, and shows a box of many lines' words in its
 * padding too.
 */
export function fieldSight(field: Field): DOMRect {
  const box = field.getBoundingClientRect();
  if (field instanceof HTMLTextAreaElement) return box;
  const style = getComputedStyle(field);
  const left = box.left + field.clientLeft + (Number.parseFloat(style.paddingLeft) || 0);
  const right =
    box.left + field.clientLeft + field.clientWidth - (Number.parseFloat(style.paddingRight) || 0);
  return new DOMRect(left, box.top, Math.max(0, right - left), box.height);
}

/**
 * The mirror that lays a text box's value out as a page would, to measure its
 * words. It sits as far up and to the side as the box is scrolled, so a
 * character's rectangle in it is where the box draws that character.
 */
export function mirrorOf(
  field: HTMLTextAreaElement | HTMLInputElement,
  /** The words to lay out, which a secret box's value never is. */
  text?: string,
  /** False for a hint, which the box draws unscrolled even when a secret box's hidden value is scrolled. */
  scrolled = true,
): HTMLDivElement {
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
    "direction",
  ] as const)
    mirror.style[property] = style[property];
  mirror.style.position = "fixed";
  mirror.style.left = `${rect.left - (scrolled ? field.scrollLeft : 0)}px`;
  mirror.style.top = `${rect.top - (scrolled ? field.scrollTop : 0)}px`;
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
  mirror.textContent = text ?? field.value;
  return mirror;
}

function pointFits(x: number, y: number, clip: DOMRect | null): boolean {
  if (clip && (y < clip.top || y > clip.bottom || x < clip.left || x > clip.right)) return false;
  return x >= 0 && x <= window.innerWidth && y >= 0 && y <= window.innerHeight;
}

/** Whether any point of a box could pass `pointFits`. */
function meetsSight(box: DOMRect, clip: DOMRect | null): boolean {
  return (
    box.right >= Math.max(0, clip?.left ?? 0) &&
    box.left <= Math.min(window.innerWidth, clip?.right ?? window.innerWidth) &&
    box.bottom >= Math.max(0, clip?.top ?? 0) &&
    box.top <= Math.min(window.innerHeight, clip?.bottom ?? window.innerHeight)
  );
}

/**
 * The first or the last of a node's characters `from` to `to` that shows, or
 * -1. The run is halved, and a half whose box is out of sight is passed over
 * whole: each measure walks the whole word, so one per character of a pasted
 * address thousands long holds the window still for seconds.
 */
function shownEdge(
  edge: "first" | "last",
  range: Range,
  node: Text,
  from: number,
  to: number,
  clip: DOMRect | null,
): number {
  range.setStart(node, from);
  range.setEnd(node, to);
  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return -1;
  if (to - from === 1)
    return pointFits(rect.left + rect.width / 2, rect.top + rect.height / 2, clip) ? from : -1;
  if (!meetsSight(rect, clip)) return -1;
  const middle = (from + to) >> 1;
  const halves: [number, number][] = [
    [from, middle],
    [middle, to],
  ];
  if (edge === "last") halves.reverse();
  for (const [start, end] of halves) {
    const found = shownEdge(edge, range, node, start, end, clip);
    if (found >= 0) return found;
  }
  return -1;
}

/** The first and last characters of a line that show, measured only when the line is not whole in view. */
function shownSpan(
  range: Range,
  node: Text,
  base: number,
  length: number,
  clip: DOMRect | null,
): { from: number; to: number } | null {
  const first = shownEdge("first", range, node, base, base + length, clip);
  if (first < 0) return null;
  const last = shownEdge("last", range, node, first, base + length, clip);
  return { from: first - base, to: last - base + 1 };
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

/** Whether an element's words run on from its parent's, as a bold word or a link inside a paragraph does. */
function isInline(element: Element, memo: Map<Element, boolean>): boolean {
  const known = memo.get(element);
  if (known !== undefined) return known;
  const { display } = getComputedStyle(element);
  const inline = display === "inline" || display === "contents";
  memo.set(element, inline);
  return inline;
}

/** The box a line belongs to: the nearest ancestor that is not inline, and a table's cells join their row. */
function unitOf(element: Element, memo: Map<Element, boolean>): Element {
  let at = element;
  while (at.parentElement && at.localName !== "td" && at.localName !== "th" && isInline(at, memo))
    at = at.parentElement;
  return (at.localName === "td" || at.localName === "th" ? at.closest("tr") : null) ?? at;
}

/**
 * The block of code a unit is in, in the language its `pre` or its `code` names (a class such as `language-ts` or a
 * `data-language`); a `pre` that names none is a block of plain text, so a range over its lines never reads the words
 * another column draws between them.
 */
export function codeBlockOf(unit: Element): HatCode | null {
  // A crewmate's edit diff: its added and unchanged rows are the file's lines in the language its path names, and its removed rows stay plain text outside the file.
  const diff = unit.closest("[data-crew-diff]");
  if (diff) {
    const kind = unit.closest("[data-diff]")?.getAttribute("data-diff");
    const language = codeLanguageOf([diff.getAttribute("data-language") ?? ""]);
    return language && (kind === "added" || kind === "context")
      ? { block: ownerOf(diff, -1), language }
      : null;
  }
  const pre = unit.closest("pre");
  if (!pre) return null;
  const code = pre.querySelector("code");
  const names = [pre, code].flatMap((element) =>
    element ? [element.getAttribute("data-language") ?? "", ...element.classList] : [],
  );
  return { block: ownerOf(pre, -1), language: codeLanguageOf(names) };
}

type Run = {
  /** The block of code the run's words are in. */
  code?: HatCode | null;
  /** The text box, or the box the run's words belong to. */
  field: Field | null;
  unit: Element;
  /** Which run of its unit this is: a button or chip inside a paragraph splits it into runs that need their own hat identities. */
  index: number;
  text: string;
  pre: boolean;
  segments: { node: Text; at: number; length: number; element: Element; clip: DOMRect | null }[];
  cell: Element | null;
  fontPx: () => number;
  clip: DOMRect | null;
};

/** The characters of a line that show, and the box of its first word, over its pieces. */
function measureLine(
  range: Range,
  pieces: HatSegment[],
): { shown: { from: number; to: number }; first: DOMRect; piece: HatSegment } | null {
  let from = -1;
  let to = -1;
  let first: DOMRect | null = null;
  let firstPiece: HatSegment | null = null;
  for (const piece of pieces) {
    const length = piece.to - piece.from;
    range.setStart(piece.node, piece.from);
    range.setEnd(piece.node, piece.to);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    if (!visibleBox(rect)) continue;
    const span = wholeInView(rect, piece.clip)
      ? { from: 0, to: length }
      : shownSpan(range, piece.node, piece.from, length, piece.clip);
    if (!span) continue;
    if (from < 0 || piece.at + span.from < from) from = piece.at + span.from;
    to = Math.max(to, piece.at + span.to);
    if (!first) {
      let at = span.from;
      while (at < span.to - 1 && !/\S/.test(piece.node.data.charAt(piece.from + at))) at += 1;
      range.setStart(piece.node, piece.from + at);
      range.setEnd(piece.node, piece.from + at + 1);
      first = range.getBoundingClientRect();
      firstPiece = piece;
    }
  }
  return first && firstPiece && from >= 0
    ? { shown: { from, to }, first, piece: firstPiece }
    : null;
}

/** Adds the lines of one run: one line, or one per newline for a text box or preformatted words. */
function addLines(out: HatLine[], range: Range, run: Run, owner: (start: number) => object): void {
  const cuts: [number, number][] = [];
  if (run.pre) {
    let start = 0;
    for (const lineText of run.text.split("\n")) {
      cuts.push([start, start + lineText.length]);
      start += lineText.length + 1;
    }
  } else cuts.push([0, run.text.length]);
  for (const [start, end] of cuts) {
    if (out.length >= HAT_SCAN_LIMIT) return;
    const text = run.text.slice(start, end);
    if (!text.trim()) continue;
    const pieces: HatSegment[] = [];
    for (const segment of run.segments) {
      const from = Math.max(start, segment.at);
      const to = Math.min(end, segment.at + segment.length);
      if (to > from)
        pieces.push({
          node: segment.node,
          at: from - start,
          from: from - segment.at,
          to: to - segment.at,
          element: segment.element,
          clip: segment.clip,
        });
    }
    const measured = measureLine(range, pieces);
    if (!measured) continue;
    const { first, piece } = measured;
    if (
      !hitsWord(
        run.field ?? piece.element,
        first.left + first.width / 2,
        first.top + first.height / 2,
      )
    )
      continue;
    out.push({
      text,
      code: run.code,
      owner: run.field ?? owner(start),
      ownerText: run.field ? run.field.value : text,
      ownerBase: run.field ? start : 0,
      segments: pieces,
      field: run.field,
      inFrame: null,
      fontPx: run.fontPx(),
      shown: measured.shown,
      top: first.top,
      left: first.left,
    });
  }
}

/**
 * The line that names an empty text box: its hint, or what the answer to
 * `noHintBox` says, laid out in the box as the browser draws a hint. The box's
 * own value is never read, so a secret box is measured the same way.
 */
function emptyBoxLine(
  range: Range,
  field: Field,
  secret: boolean,
  noHint: NoHintBox,
): { line: HatLine; mirror: HTMLElement } | null {
  const label = emptyBoxLabel(field, noHint);
  if (!label) return null;
  const mirror = mirrorOf(field, label.text, false);
  // The browser lays a hint out by the box's ::placeholder style, which may center it, as the message box does.
  if (label.kind === "hint")
    mirror.style.textAlign = getComputedStyle(field, "::placeholder").textAlign;
  document.body.append(mirror);
  const rect = field.getBoundingClientRect();
  const piece: HatSegment = {
    node: mirror.firstChild as Text,
    at: 0,
    from: 0,
    to: label.text.length,
    element: field,
    clip: rect,
  };
  const measured = measureLine(range, [piece]);
  const word = firstWord(label.text);
  if (
    !measured ||
    !word ||
    !hitsWord(
      field,
      measured.first.left + measured.first.width / 2,
      measured.first.top + measured.first.height / 2,
    )
  ) {
    mirror.remove();
    return null;
  }
  const style = getComputedStyle(field);
  const inner =
    field.clientWidth -
    Number.parseFloat(style.paddingLeft) -
    Number.parseFloat(style.paddingRight);
  return {
    mirror,
    line: {
      text: label.text,
      owner: field,
      ownerText: "",
      ownerBase: 0,
      segments: [piece],
      field,
      inFrame: null,
      fontPx: Number.parseFloat(style.fontSize) || 14,
      shown: { from: 0, to: word.length },
      top: measured.first.top,
      left: measured.first.left,
      empty: {
        kind: label.kind,
        secret,
        width: Number.isFinite(inner) ? Math.max(inner, 0) : rect.width,
        height: measured.first.height,
        fontFamily: style.fontFamily,
      },
    },
  };
}

/** Every line of text in the window, in reading order, with the text boxes' own values. */
export function scanHatLines(
  root: HTMLElement = document.body,
  /** What a box with no hint shows (`noHintBox`, docs/hats.md, "Empty boxes"), or `off`, which reads no empty box. */
  noHint: EmptyBoxMode = "name",
): HatScan {
  const out: HatLine[] = [];
  const mirrors: HTMLElement[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      if (node instanceof Element) {
        if (node.hasAttribute("data-hats-overlay") || node.hasAttribute("data-hats-mirror"))
          return NodeFilter.FILTER_REJECT;
        // An inert part is one the window took out of reach, such as command
        // search fading out as it closes. Hit testing passes through it, so
        // `hitsWord` meets whatever lies beneath, which can be an ancestor of
        // its words: their hats would float where it was once it has gone,
        // and take cheap hats from the words that stay.
        if (node instanceof HTMLElement && node.inert) return NodeFilter.FILTER_REJECT;
        if (
          node.tagName === "BR" ||
          (SKIPPED.has(node.tagName.toUpperCase()) && !(node instanceof SVGElement))
        )
          return NodeFilter.FILTER_ACCEPT;
        const closed =
          node.parentElement instanceof HTMLDetailsElement &&
          !node.parentElement.open &&
          node.tagName !== "SUMMARY";
        return (node instanceof HTMLElement && node.hidden) || closed
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const range = document.createRange();
  const shown = new Map<Element, boolean>();
  const clips = new Map<Element, DOMRect | null>();
  const inline = new Map<Element, boolean>();
  const inView = new Map<Element, boolean>();
  const runs: Run[] = [];
  const empties: { field: Field; secret: boolean }[] = [];
  const unitRuns = new Map<Element, number>();
  let run: Run | null = null;
  let counted = 0;
  for (let node = walker.nextNode(); node && counted < HAT_SCAN_LIMIT; node = walker.nextNode()) {
    if (node instanceof HTMLBRElement) {
      if (run) run.text += run.pre ? "\n" : " ";
      continue;
    }
    if (node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement) {
      run = null;
      if (!isEntryBox(node) || !visibleBox(node.getBoundingClientRect()) || !seen(node, shown))
        continue;
      // A secret box is never read, so it wears the empty box's hat whatever it holds.
      const secret = isSecretBox(node);
      if (secret || !node.value) {
        // A disabled box cannot take focus, so a hat on it would answer done and move nothing.
        if (node.disabled || noHint === "off") continue;
        empties.push({ field: node, secret });
        counted += 1;
        continue;
      }
      if (node instanceof HTMLInputElement && node.type !== "text") continue;
      const mirror = mirrorOf(node);
      document.body.append(mirror);
      mirrors.push(mirror);
      const field = node;
      const sight = fieldSight(field);
      runs.push({
        field,
        unit: field,
        index: 0,
        text: field.value,
        pre: true,
        segments: [
          {
            node: mirror.firstChild as Text,
            at: 0,
            length: field.value.length,
            element: field,
            clip: sight,
          },
        ],
        cell: null,
        fontPx: () => Number.parseFloat(getComputedStyle(field).fontSize) || 14,
        clip: sight,
      });
      counted += 1;
      continue;
    }
    if (!(node instanceof Text) || !node.data) continue;
    const parent = node.parentElement;
    if (!parent || SKIPPED.has(parent.tagName.toUpperCase()) || !wearsHats(parent)) continue;
    // The hidden text of a closed details still measures, so its state decides: only its summary shows.
    if (parent instanceof HTMLDetailsElement && !parent.open) continue;
    const unit = unitOf(parent, inline);
    // In view is the unit's judgment, not the piece's: a link scrolled out of a showing
    // paragraph keeps its characters in the line, so the offsets after it never shift.
    let visible = inView.get(parent);
    if (visible === undefined) {
      visible = visibleBox(unit.getBoundingClientRect()) && seen(parent, shown);
      inView.set(parent, visible);
    }
    if (!visible) continue;
    if (!run || run.unit !== unit) {
      const index: number = unitRuns.get(unit) ?? 0;
      unitRuns.set(unit, index + 1);
      run = {
        code: codeBlockOf(unit),
        field: null,
        unit,
        index,
        text: "",
        pre: getComputedStyle(unit).whiteSpace.startsWith("pre"),
        segments: [],
        cell: null,
        fontPx: () => Number.parseFloat(getComputedStyle(parent).fontSize) || 14,
        clip: null,
      };
      runs.push(run);
      counted += 1;
    }
    const cell = parent.closest("td, th");
    if (run.segments.length && cell !== run.cell) run.text += " ";
    run.cell = cell;
    run.segments.push({
      node,
      at: run.text.length,
      length: node.data.length,
      element: parent,
      clip: clipOf(parent, clips),
    });
    run.text += run.pre ? node.data : node.data.replace(/\n/g, " ");
  }
  for (const one of runs)
    addLines(out, range, one, (start) =>
      ownerOf(one.unit, one.index * 10_000_000 + (one.pre ? start : 0)),
    );
  for (const { field, secret } of empties) {
    if (out.length >= HAT_SCAN_LIMIT || noHint === "off") break;
    const line = emptyBoxLine(range, field, secret, noHint);
    if (!line) continue;
    mirrors.push(line.mirror);
    out.push(line.line);
  }
  return {
    lines: inReadingOrder(out),
    release: () => {
      for (const mirror of mirrors) mirror.remove();
    },
  };
}

/** About halfway down a line's first word: its top and half its font size. */
const middleOf = (line: Pick<HatLine, "top" | "fontPx">) => line.top + line.fontPx / 2;

/**
 * Lines in reading order: down the window a row at a time, and along each row
 * in the window's direction. Lines share a row when their first words'
 * middles are less than half the smaller font size apart, so a thread's
 * speaker mark, set a pixel lower in a smaller font beside its message, reads
 * before it. A row is measured from its first line, never from the line
 * before, so lines a few pixels apart each never chain into one long row.
 */
export function inReadingOrder<Line extends Pick<HatLine, "top" | "left" | "fontPx">>(
  lines: readonly Line[],
): Line[] {
  const rightToLeft = document.documentElement.dir === "rtl";
  const along = (a: Line, b: Line) => (rightToLeft ? b.left - a.left : a.left - b.left);
  const down = [...lines].sort((a, b) => middleOf(a) - middleOf(b) || along(a, b));
  const out: Line[] = [];
  let row: Line[] = [];
  for (const line of down) {
    const first = row[0];
    if (first && middleOf(line) - middleOf(first) >= Math.min(first.fontPx, line.fontPx) / 2) {
      out.push(...row.sort(along));
      row = [];
    }
    row.push(line);
  }
  out.push(...row.sort(along));
  return out;
}

/**
 * The part of an element that shows in the window: its box cut by every
 * ancestor that hides or scrolls its overflow and by the window itself. Null
 * when none of it shows.
 */
export function shownBox(element: Element): DOMRect | null {
  const box = element.getBoundingClientRect();
  const above = element.parentElement ? clipOf(element.parentElement, new Map()) : null;
  const left = Math.max(box.left, above?.left ?? 0, 0);
  const top = Math.max(box.top, above?.top ?? 0, 0);
  const right = Math.min(box.right, above?.right ?? window.innerWidth, window.innerWidth);
  const bottom = Math.min(box.bottom, above?.bottom ?? window.innerHeight, window.innerHeight);
  return right > left && bottom > top ? new DOMRect(left, top, right - left, bottom - top) : null;
}
