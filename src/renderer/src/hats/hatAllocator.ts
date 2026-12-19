import { type HatsSettings, hatStyleMap } from "@shared/hats";
import { HatStability, Position, Range, type TextEditor, type TokenHat } from "./engine/common";
import { allocateHats } from "./engine/engine/allocateHats";
import {
  TokenGraphemeSplitter,
  UNKNOWN,
} from "./engine/engine/tokenGraphemeSplitter/tokenGraphemeSplitter";
import { type HatLine, pointIn } from "./hatTargets";

/** A word wearing a hat, placed in the window and ready to be taken (docs/hats.md). */
export type PlacedHat = {
  /** Stable for a word at one place in the document, so the overlay keeps its element. */
  id: string;
  style: string;
  /** The character the hat sits over, as Cursorless names it: one of its default graphemes. */
  grapheme: string;
  x: number;
  y: number;
  word: string;
  fontPx: number;
  line: HatLine;
  /** The word's characters in its line's own text. */
  from: number;
  to: number;
  /** The word's characters in its owner's text, which a text box's value is. */
  start: number;
  end: number;
};

/** A hat on a word of a card's page, whose place only that page can measure. */
export type FramedHat = { hat: TokenHat; line: HatLine };

const splitter = new TokenGraphemeSplitter();

/** Cursorless's wordSeparators default, which only the tokenizer reads. */
const ide = { configuration: { getOwnConfiguration: () => ["_"] } };

/** The previous allocation, which the engine keeps hats stable against. */
let previous: readonly TokenHat[] = [];

/**
 * Each line's offsets start at a slot that belongs to the line itself, the
 * element, text box or page owner it came from plus where in it the line starts, never
 * to its place among the lines in view. The engine recognises a word's old hat
 * by the word's offsets, so scrolling, or text above changing, must not move
 * them. A text box is keyed by the box, since its measuring mirror is new on
 * every scan, and when its text changes the slots of the lines after the edit
 * follow their lines to their new starts (`carried`).
 */
const SLOT_SPAN = 2 ** 24;
type Kept = { text: string; slots: Map<number, number> };
let kept = new WeakMap<object, Kept>();
let slots = 0;

export function forgetHats(): void {
  previous = [];
  kept = new WeakMap();
  slots = 0;
}

/** The slots of an earlier text, moved to where their lines start in the new one. */
function carried(before: Kept, text: string): Map<number, number> {
  const old = before.text;
  let prefix = 0;
  while (prefix < old.length && prefix < text.length && old[prefix] === text[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < old.length - prefix &&
    suffix < text.length - prefix &&
    old[old.length - 1 - suffix] === text[text.length - 1 - suffix]
  )
    suffix += 1;
  const moved = new Map<number, number>();
  const shift = text.length - old.length;
  // Lines after the edit come first: a line that starts where the edit ends, as after Enter
  // at the end of a line, goes on to its new start, never stays on the blank line before it.
  for (const [base, slot] of before.slots) {
    const at = base + shift;
    if (base >= old.length - suffix && (at === 0 || text[at - 1] === "\n")) moved.set(at, slot);
  }
  const taken = new Set(moved.values());
  for (const [base, slot] of before.slots) {
    if (taken.has(slot)) continue;
    if (base <= prefix && !moved.has(base)) moved.set(base, slot);
  }
  return moved;
}

function slotFor(line: HatLine, round: Set<object>): number {
  const { owner } = line;
  const text = line.ownerText;
  let held = kept.get(owner);
  if (!held) {
    held = { text, slots: new Map() };
    kept.set(owner, held);
  } else if (!round.has(owner) && held.text !== text) {
    held = { text, slots: carried(held, text) };
    kept.set(owner, held);
  }
  round.add(owner);
  const known = held.slots.get(line.ownerBase);
  if (known !== undefined) return known;
  const slot = slots++;
  held.slots.set(line.ownerBase, slot);
  return slot;
}

/** The window's lines as the one text editor Cursorless's allocator ranks tokens in. */
function editorOf(lines: readonly HatLine[], at: { x: number; y: number }): TextEditor {
  const round = new Set<object>();
  const starts = lines.map((line) => slotFor(line, round) * SLOT_SPAN);
  const offsetAt = (position: Position) => (starts[position.line] ?? 0) + position.character;
  const lineAt = (offset: number) => {
    const found = starts.indexOf(Math.floor(offset / SLOT_SPAN) * SLOT_SPAN);
    return found < 0 ? lines.length - 1 : found;
  };
  const positionAt = (offset: number) => {
    const line = lineAt(offset);
    return new Position(line, offset - (starts[line] ?? 0));
  };
  const getText = (range?: Range) => {
    if (!range) return lines.map((line) => line.text).join("\n");
    const out: string[] = [];
    for (let at = range.start.line; at <= range.end.line; at++) {
      const text = lines[at]?.text ?? "";
      out.push(
        text.slice(
          at === range.start.line ? range.start.character : 0,
          at === range.end.line ? range.end.character : text.length,
        ),
      );
    }
    return out.join("\n");
  };
  const nearest = lines.reduce(
    (best, line, index) => {
      const distance = (line.left - at.x) ** 2 + (line.top - at.y) ** 2;
      return distance < best.distance ? { distance, index } : best;
    },
    { distance: Number.POSITIVE_INFINITY, index: 0 },
  );
  return {
    id: "window",
    document: {
      languageId: "plaintext",
      getText,
      offsetAt,
      positionAt,
    },
    visibleRanges: lines.map(
      (line, index) =>
        new Range(
          new Position(index, line.shown?.from ?? 0),
          new Position(index, line.shown?.to ?? 0),
        ),
    ),
    selections: [{ active: new Position(nearest.index, 0) }],
  };
}

/**
 * Allocates hats over the lines with Cursorless's own allocator, near `at`
 * first, and remembers them so the next allocation keeps each word's hat.
 */
export function allocateOver(
  lines: readonly HatLine[],
  settings: HatsSettings,
  at: { x: number; y: number },
): readonly TokenHat[] {
  if (lines.length === 0) {
    previous = [];
    return previous;
  }
  const editor = editorOf(lines, at);
  previous = allocateHats({
    ide,
    tokenGraphemeSplitter: splitter,
    enabledHatStyles: hatStyleMap(settings),
    forceTokenHats: undefined,
    oldTokenHats: previous,
    hatStability: HatStability.balanced,
    activeTextEditor: editor,
    visibleTextEditors: [editor],
  });
  return previous;
}

/**
 * Places hats over the lines and measures where each in the window's own
 * document sits. Hats whose character is not one a person can type
 * (Cursorless's unknown grapheme) are left off, since no key names them. A hat
 * on a card's page is returned apart, for that page to measure.
 */
export function placeHats(
  lines: readonly HatLine[],
  settings: HatsSettings,
  at: { x: number; y: number },
): { placed: PlacedHat[]; framed: FramedHat[] } {
  const hats = allocateOver(lines, settings, at);
  const range = document.createRange();
  const placed: PlacedHat[] = [];
  const framed: FramedHat[] = [];
  for (const hat of hats) {
    if (hat.grapheme === UNKNOWN) continue;
    const line = lines[hat.hatRange.start.line];
    if (!line) continue;
    if (line.inFrame) {
      framed.push({ hat, line });
      continue;
    }
    const point = pointIn(line, hat.hatRange.start.character, "start");
    if (!point) continue;
    range.setStart(point.node, point.offset);
    range.setEnd(point.node, point.offset + 1);
    const rect = range.getBoundingClientRect();
    placed.push(
      placedHat(hat, line, rect.left + rect.width / 2, rect.top + line.yShift, line.fontPx),
    );
  }
  return { placed, framed };
}

export function placedHat(
  hat: TokenHat,
  line: HatLine,
  x: number,
  y: number,
  fontPx: number,
): PlacedHat {
  const from = hat.token.range.start.character;
  return {
    id: `${hat.token.offsets.start}:${hat.token.offsets.end}`,
    style: hat.hatStyle,
    grapheme: hat.grapheme,
    x,
    y,
    word: hat.token.text,
    fontPx,
    line,
    from,
    to: from + hat.token.text.length,
    start: line.ownerBase + from,
    end: line.ownerBase + from + hat.token.text.length,
  };
}
