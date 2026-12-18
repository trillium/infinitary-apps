import { type HatsSettings, hatStyleMap } from "@shared/hats";
import { HatStability, type TokenHat } from "../cursorless/lib-common/index";
import { DisabledTalonSpokenForms } from "../cursorless/lib-engine/disabledComponents/DisabledTalonSpokenForms";
import {
  TokenGraphemeSplitter,
  UNKNOWN,
} from "../cursorless/lib-engine/tokenGraphemeSplitter/tokenGraphemeSplitter";
import { allocateHats } from "../cursorless/lib-engine/util/allocateHats";
import type { HatLine, HatScan } from "./hatTargets";
import { SLOT_SPAN, WindowEditor } from "./windowEditor";
import { WindowIde } from "./windowIde";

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

/** The IDE the allocator and the engine share (`windowIde.ts`). */
export const windowIde = new WindowIde();
const splitter = new TokenGraphemeSplitter(windowIde, new DisabledTalonSpokenForms());

/** The previous allocation, which the engine keeps hats stable against. */
let previous: readonly TokenHat[] = [];

/**
 * Each line's offsets start at a slot that belongs to the line itself, the
 * text node or text box it came from plus where in it the line starts, never
 * to its place among the lines in view. The engine recognises a word's old hat
 * by the word's offsets, so scrolling, or text above changing, must not move
 * them. A text box is keyed by the box, since its measuring mirror is new on
 * every scan, and when its text changes the slots of the lines after the edit
 * follow their lines to their new starts (`carried`).
 */
type Kept = { text: string; slots: Map<number, number> };
let kept = new WeakMap<object, Kept>();
let slots = 0;

export function forgetHats(): void {
  previous = [];
  latest = null;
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
  const owner = line.field ?? line.node;
  const text = line.field ? line.field.value : line.node.data;
  let held = kept.get(owner);
  if (!held) {
    held = { text, slots: new Map() };
    kept.set(owner, held);
  } else if (!round.has(owner) && held.text !== text) {
    held = { text, slots: carried(held, text) };
    kept.set(owner, held);
  }
  round.add(owner);
  const known = held.slots.get(line.base);
  if (known !== undefined) return known;
  const slot = slots++;
  held.slots.set(line.base, slot);
  return slot;
}

/** The window's lines as the one text editor Cursorless's allocator ranks tokens in, and its commands run on. */
function editorOf(lines: readonly HatLine[], at: { x: number; y: number }): WindowEditor {
  const round = new Set<object>();
  const starts = lines.map((line) => slotFor(line, round) * SLOT_SPAN);
  const nearest = lines.reduce(
    (best, line, index) => {
      const distance = (line.left - at.x) ** 2 + (line.top - at.y) ** 2;
      return distance < best.distance ? { distance, index } : best;
    },
    { distance: Number.POSITIVE_INFINITY, index: 0 },
  );
  return new WindowEditor(lines, starts, nearest.index);
}

/** An editor over the lines with no hats, for a command that names text without one. */
export function editorOver(lines: readonly HatLine[], at: { x: number; y: number }): WindowEditor {
  const editor = editorOf(lines, at);
  editor.goLive();
  windowIde.setEditor(editor);
  return editor;
}

/** The editor and hats the last allocation made, which a spoken command names (`latestPlacement`). */
let latest: { editor: WindowEditor; hats: readonly TokenHat[] } | null = null;

export function latestPlacement(): { editor: WindowEditor; hats: readonly TokenHat[] } | null {
  return latest;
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
    latest = null;
    return previous;
  }
  const editor = editorOf(lines, at);
  windowIde.setEditor(editor);
  previous = allocateHats({
    ide: windowIde,
    tokenGraphemeSplitter: splitter,
    enabledHatStyles: hatStyleMap(settings),
    forceTokenHats: undefined,
    oldTokenHats: previous,
    hatStability: HatStability.balanced,
    activeTextEditor: editor,
    visibleTextEditors: [editor],
  });
  editor.goLive();
  latest = { editor, hats: previous };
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
