import { type HatsSettings, hatStyleMap } from "@shared/hats";
import { HatStability, Position, Range, type TextEditor, type TokenHat } from "./engine/common";
import { allocateHats } from "./engine/engine/allocateHats";
import {
  TokenGraphemeSplitter,
  UNKNOWN,
} from "./engine/engine/tokenGraphemeSplitter/tokenGraphemeSplitter";
import type { HatLine, HatScan } from "./hatTargets";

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
  /** The word's characters in its node's or text box's own text. */
  start: number;
  end: number;
};

const splitter = new TokenGraphemeSplitter();

/** Cursorless's wordSeparators default, which only the tokenizer reads. */
const ide = { configuration: { getOwnConfiguration: () => ["_"] } };

/** The previous allocation, which the engine keeps hats stable against. */
let previous: readonly TokenHat[] = [];

export function forgetHats(): void {
  previous = [];
  slotOf = new WeakMap();
  slots = 0;
}

/**
 * Each line's offsets start at a slot that belongs to the line itself, the
 * text node or text box it came from plus where in it the line starts, never
 * to its place among the lines in view. The engine recognises a word's old hat
 * by the word's offsets, so scrolling or a line above changing length must not
 * move them. A text box is keyed by the box, since its measuring mirror is new
 * on every scan.
 */
const SLOT_SPAN = 2 ** 24;
let slotOf = new WeakMap<object, Map<number, number>>();
let slots = 0;

function slotFor(line: HatLine): number {
  const owner = line.field ?? line.node;
  const bases = slotOf.get(owner) ?? new Map<number, number>();
  slotOf.set(owner, bases);
  const known = bases.get(line.base);
  if (known !== undefined) return known;
  const slot = slots++;
  bases.set(line.base, slot);
  return slot;
}

/** The window's lines as the one text editor Cursorless's allocator ranks tokens in. */
function editorOf(lines: readonly HatLine[], at: { x: number; y: number }): TextEditor {
  const starts = lines.map((line) => slotFor(line) * SLOT_SPAN);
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
 * Places hats over the scanned lines and measures where each sits. Hats whose
 * character is not one a person can type (Cursorless's unknown grapheme) are
 * left off, since no key names them.
 */
export function placeHats(
  scan: HatScan,
  settings: HatsSettings,
  at: { x: number; y: number },
): PlacedHat[] {
  const { lines } = scan;
  const hats = allocateOver(lines, settings, at);
  const range = document.createRange();
  const placed: PlacedHat[] = [];
  for (const hat of hats) {
    if (hat.grapheme === UNKNOWN) continue;
    const line = lines[hat.hatRange.start.line];
    if (!line) continue;
    range.setStart(line.node, line.base + hat.hatRange.start.character);
    range.setEnd(line.node, line.base + hat.hatRange.end.character);
    const rect = range.getBoundingClientRect();
    const start = line.base + hat.token.range.start.character;
    placed.push({
      id: `${hat.token.offsets.start}:${hat.token.offsets.end}`,
      style: hat.hatStyle,
      grapheme: hat.grapheme,
      x: rect.left + rect.width / 2,
      y: rect.top + line.yShift,
      word: hat.token.text,
      fontPx: line.fontPx,
      line,
      start,
      end: start + hat.token.text.length,
    });
  }
  return placed;
}
