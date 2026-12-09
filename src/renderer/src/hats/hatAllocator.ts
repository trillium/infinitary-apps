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
}

/** The window's lines as the one text editor Cursorless's allocator ranks tokens in. */
function editorOf(lines: readonly HatLine[], at: { x: number; y: number }): TextEditor {
  const starts: number[] = [];
  let length = 0;
  for (const line of lines) {
    starts.push(length);
    length += line.text.length + 1;
  }
  const text = lines.map((line) => line.text).join("\n");
  const offsetAt = (position: Position) =>
    (starts[position.line] ?? text.length) + position.character;
  const positionAt = (offset: number) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((starts[middle] ?? 0) <= offset) low = middle;
      else high = middle - 1;
    }
    return new Position(low, offset - (starts[low] ?? 0));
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
      getText: (range) => (range ? text.slice(offsetAt(range.start), offsetAt(range.end)) : text),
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
 * Allocates hats over the scanned lines with Cursorless's own allocator, near
 * `at` first, and measures where each hat sits. Hats whose character is not
 * one a person can type (Cursorless's unknown grapheme) are left off, since no
 * key names them.
 */
export function placeHats(
  scan: HatScan,
  settings: HatsSettings,
  at: { x: number; y: number },
): PlacedHat[] {
  const { lines } = scan;
  if (lines.length === 0) {
    previous = [];
    return [];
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
  const range = document.createRange();
  const placed: PlacedHat[] = [];
  for (const hat of previous) {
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
