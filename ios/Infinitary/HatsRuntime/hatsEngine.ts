import { cursorlessEngineFrom } from "../../../src/shared/cursorlessEngine";
import {
  DEFAULT_HATS,
  type HatAction,
  type HatsSettings,
  type HatTaking,
  hatLift,
  hatModeStep,
  hatSize,
  hatStyleKeys,
  hatStyleMap,
  hatsSettingsSchema,
  hatWrites,
  parseHatStyle,
} from "../../../src/shared/hats";
import { HAT_ACTION_WORDS, hatLegend } from "../../../src/shared/hatWords";
import { setCurrentLanguage } from "../../../src/shared/i18n/current";
import * as m from "../../../src/shared/i18n/messages.generated";
import {
  FakeIDE,
  HatStability,
  Position,
  Range,
  Selection,
  type TextEditor,
  type TokenHat,
} from "../../../src/renderer/src/cursorless/lib-common/index";
import { DisabledTalonSpokenForms } from "../../../src/renderer/src/cursorless/lib-engine/disabledComponents/DisabledTalonSpokenForms";
import {
  TokenGraphemeSplitter,
  UNKNOWN,
} from "../../../src/renderer/src/cursorless/lib-engine/tokenGraphemeSplitter/tokenGraphemeSplitter";
import { allocateHats } from "../../../src/renderer/src/cursorless/lib-engine/util/allocateHats";
import { setWordSeparators } from "../../../src/renderer/src/hats/fork_wordSeparators";
import { WindowDocument } from "../../../src/renderer/src/hats/windowDocument";

/**
 * Cursorless hats on the phone (docs/hats.md, "On the iPhone"): the script the
 * app runs in JavaScriptCore, with no page, no network and no timers. The
 * phone reads the words in frame from the screen and hands them over as
 * lines; every rule in between is the code the desktop window runs, Cursorless's
 * own allocator over the window's document included, bundled by
 * `node scripts/generate-phone-hats.ts`. Each function takes and answers
 * JSON text, the whole seam with the phone's Swift.
 */

/** One line of words the phone read in frame, in window points, top to bottom. */
type PhoneLine = { text: string; left: number; top: number };

/** A hat the phone draws: over which characters of which line, and how it is named. */
type PhoneHat = {
  line: number;
  /** The word's characters in its line. */
  start: number;
  end: number;
  /** The character the hat sits over, as offsets in its line. */
  at: number;
  style: string;
  color: string;
  shape: string;
  grapheme: string;
  word: string;
  /** What hat mode types to name it: ⇧ with the colour's and the shape's letters, then the character. */
  keys: string;
};

/**
 * The phone reads no node, so a line's slot, a number apart from its offsets,
 * belongs to its text: the same words read again after a scroll keep their
 * slot, and so their hats (`carried`). Lines that say the same thing take the next slot of that text in
 * reading order. The slots are forgotten past `KEPT_SLOTS`, so a long session
 * starts one allocation afresh rather than keep every line it ever read.
 */
const KEPT_SLOTS = 20_000;
let slots = new Map<string, number>();
let nextSlot = 0;
let previous: readonly TokenHat[] = [];
/** The lines the last allocation read and their slots, by the line numbers its hats name. */
let previousLines: readonly PhoneLine[] = [];
let previousSlots: readonly number[] = [];

function forgetAll(): void {
  slots = new Map();
  nextSlot = 0;
  previous = [];
  previousLines = [];
  previousSlots = [];
}

function slotsOf(lines: readonly PhoneLine[]): number[] {
  if (slots.size > KEPT_SLOTS) forgetAll();
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const nth = seen.get(line.text) ?? 0;
    seen.set(line.text, nth + 1);
    const key = `${nth}\u0000${line.text}`;
    const known = slots.get(key);
    if (known !== undefined) return known;
    const slot = nextSlot++;
    slots.set(key, slot);
    return slot;
  });
}

/** The saved row as the computer answered it, or the defaults where it cannot be read, as every window does. */
export function settings(raw: string): string {
  let value: unknown = null;
  try {
    value = JSON.parse(raw);
  } catch {
    value = null;
  }
  const parsed = hatsSettingsSchema.safeParse(value);
  return JSON.stringify(parsed.success ? parsed.data : DEFAULT_HATS);
}

/** The IDE the allocator reads its configuration from: the computer's word separators, and defaults otherwise. The phone runs no Cursorless command. */
const ide = new FakeIDE();
const splitter = new TokenGraphemeSplitter(ide, new DisabledTalonSpokenForms());

/** Splits identifiers by the computer's word separators row from the next allocation on; `null` is a row not read or not kept there. */
export function configure(raw: string): void {
  setWordSeparators(ide, cursorlessEngineFrom(JSON.parse(raw)));
}

/** The words in frame as the one editor Cursorless ranks tokens in, each line with its slot. */
class PhoneEditor implements TextEditor {
  readonly id = "phone";
  readonly isActive = true;
  readonly options = { insertSpaces: true, tabSize: 4 };
  readonly document: WindowDocument;
  readonly visibleRanges: Range[];
  readonly lines: readonly PhoneLine[];
  readonly slots: readonly number[];
  /** Hats are ranked from a cursor on the line nearest the focused control, as in the window. */
  readonly selections: Selection[];

  constructor(lines: readonly PhoneLine[], slots: readonly number[], nearest: number) {
    this.lines = lines;
    this.slots = slots;
    this.document = new WindowDocument(lines);
    this.visibleRanges = lines.map(
      (line, index) => new Range(new Position(index, 0), new Position(index, line.text.length)),
    );
    this.selections = [new Selection(nearest, 0, nearest, 0)];
  }

  isEqual(other: TextEditor): boolean {
    return other.id === this.id;
  }
}

const wordsOf = (text: string) => text.split(/\s+/).filter((word) => word !== "");

/**
 * The last allocation's hats, each on its word in this reading. Cursorless
 * keys an old hat by its token's offsets, which count through the text in
 * frame, so a line that moves, as in a scroll, would hand its words other
 * hats unless they move with it. A line read again word for word keeps its
 * slot, and its hats move to the same characters on its line now. A line
 * read a little differently, as at the frame's edge where a bar's blur hides
 * a word, or where a mark reads as a letter, takes a new slot. Each such old
 * line pairs with the new line in this reading that shares more than half the
 * words of the longer of the two, the one sharing most first, and each of its
 * hats moves to the same occurrence of its word there. Only a line no hat
 * stands on takes them, so no word holds two old hats.
 */
function carried(
  hats: readonly TokenHat[],
  before: readonly PhoneLine[],
  slots: readonly number[],
  editor: PhoneEditor,
): TokenHat[] {
  const lines = editor.lines;
  const lineOf = new Map(editor.slots.map((slot, line) => [slot, line]));
  const then = new Set(slots);
  const pairs = new Map<number, number>();
  const taken = new Set<number>();
  const candidates: { from: number; to: number; shared: number }[] = [];
  for (const [from, was] of before.entries()) {
    if (lineOf.has(slots[from] ?? -1)) continue;
    const oldWords = wordsOf(was.text);
    for (const [to, line] of lines.entries()) {
      if (then.has(editor.slots[to] ?? -1)) continue;
      const words = new Set(wordsOf(line.text));
      const shared = oldWords.filter((word) => words.has(word)).length;
      if (shared * 2 > Math.max(oldWords.length, words.size)) candidates.push({ from, to, shared });
    }
  }
  for (const { from, to } of candidates.sort((a, b) => b.shared - a.shared)) {
    if (pairs.has(from) || taken.has(to)) continue;
    pairs.set(from, to);
    taken.add(to);
  }
  const document = editor.document;
  const kept: TokenHat[] = [];
  for (const hat of hats) {
    const from = hat.token.range.start.line;
    const moved = movedTo(hat, before[from], {
      same: lineOf.get(slots[from] ?? -1),
      paired: pairs.get(from),
      lines,
    });
    if (!moved) continue;
    const { to, character } = moved;
    const start = new Position(to, character);
    const end = new Position(to, character + hat.token.text.length);
    const at = character + hat.hatRange.start.character - hat.token.range.start.character;
    kept.push({
      ...hat,
      token: {
        editor,
        text: hat.token.text,
        range: new Range(start, end),
        offsets: { start: document.offsetAt(start), end: document.offsetAt(end) },
      },
      hatRange: new Range(new Position(to, at), new Position(to, at + hat.grapheme.length)),
    });
  }
  return kept;
}

/** Where an old hat's word sits in this reading: the same characters on its own line, or the same occurrence of the word on the line it paired with. */
function movedTo(
  hat: TokenHat,
  was: PhoneLine | undefined,
  now: { same: number | undefined; paired: number | undefined; lines: readonly PhoneLine[] },
): { to: number; character: number } | null {
  const from = hat.token.range.start.character;
  if (now.same !== undefined) return { to: now.same, character: from };
  if (now.paired === undefined || !was) return null;
  const nth = occurrences(was.text, hat.token.text).indexOf(from);
  const character = occurrences(now.lines[now.paired]?.text ?? "", hat.token.text)[nth];
  if (nth < 0 || character === undefined) return null;
  return { to: now.paired, character };
}

/** Where `token` starts in `text`, each time it appears. */
function occurrences(text: string, token: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(token); at >= 0 && token !== ""; at = text.indexOf(token, at + 1)) found.push(at);
  return found;
}

/** Hats over the lines in frame, near `at` first, each word keeping its hat from the last allocation. */
export function allocate(input: string): string {
  const { lines, row, at } = JSON.parse(input) as {
    lines: PhoneLine[];
    row: HatsSettings;
    at: { x: number; y: number };
  };
  if (lines.length === 0) {
    previous = [];
    previousLines = [];
    previousSlots = [];
    return "[]";
  }
  const distanceTo = (line: PhoneLine) => (line.left - at.x) ** 2 + (line.top - at.y) ** 2;
  const nearest = lines.reduce(
    (best, line, index) => (distanceTo(line) < distanceTo(lines[best] ?? line) ? index : best),
    0,
  );
  const editor = new PhoneEditor(lines, slotsOf(lines), nearest);
  const kept = carried(previous, previousLines, previousSlots, editor);
  previousLines = lines;
  previousSlots = editor.slots;
  previous = allocateHats({
    ide,
    tokenGraphemeSplitter: splitter,
    enabledHatStyles: hatStyleMap(row),
    forceTokenHats: undefined,
    oldTokenHats: kept,
    hatStability: HatStability.balanced,
    activeTextEditor: editor,
    visibleTextEditors: [editor],
  });
  const hats: PhoneHat[] = [];
  for (const hat of previous) {
    if (hat.grapheme === UNKNOWN) continue;
    const style = parseHatStyle(hat.hatStyle);
    hats.push({
      line: hat.hatRange.start.line,
      start: hat.token.range.start.character,
      end: hat.token.range.end.character,
      at: hat.hatRange.start.character,
      style: hat.hatStyle,
      color: style?.color ?? "default",
      shape: style?.shape ?? "default",
      grapheme: hat.grapheme,
      word: hat.token.text,
      keys: hatStyleKeys(hat.hatStyle) + hat.grapheme,
    });
  }
  return JSON.stringify(hats);
}

/** Forgets every slot and the last allocation, as when Cursorless turns off. */
export function forget(): void {
  forgetAll();
}

/**
 * One press in hat mode, the desktop's own step: `press` is the key as the
 * window's keyboard names it (`key`, `code` and the four modifiers).
 */
export function step(input: string): string {
  const { taking, press, hats } = JSON.parse(input) as {
    taking: HatTaking;
    press: Parameters<typeof hatModeStep>[1];
    hats: PhoneHat[];
  };
  const named = hats.map((hat, index) => ({ ...hat, index }));
  const next = hatModeStep(taking, press, named);
  switch (next.kind) {
    case "hat":
      return JSON.stringify({
        kind: "hat",
        index: next.hat.index,
        action: next.action,
        writes: hatWrites(next.action),
      });
    case "none":
      return JSON.stringify({ kind: "none", taking: next.taking, notice: m.hatsNoHat({ keys: next.keys }) });
    default:
      return JSON.stringify(next);
  }
}

/** A hat's drawn size and lift in points for words this tall, as the size and height rows ask. */
export function measure(input: string): string {
  const { fontPx, row } = JSON.parse(input) as { fontPx: number; row: HatsSettings };
  // The desktop draws a hat a little under half its word's font size wide.
  return JSON.stringify({
    size: hatSize(fontPx * 0.45, row.sizeAdjustment),
    lift: hatLift(fontPx, row.verticalOffset),
  });
}

/** Hat mode's status line and legend for an action, in the phone's language. */
export function status(input: string): string {
  const { action, row } = JSON.parse(input) as { action: HatAction; row: HatsSettings };
  return JSON.stringify({
    line: m.hatsModeLine({ action: HAT_ACTION_WORDS[action]() }),
    legend: hatLegend(row).map((item) => ({ keys: `⇧${item.keys}`, word: item.word })),
  });
}

/** The words for what a hat could not do, by the desktop's own names for each. */
const NOTICES = {
  notEditable: m.hatsNotEditable,
  wordMoved: m.hatsWordMoved,
  noTextBox: m.hatsNoTextBox,
  nothingToFollow: m.hatsNothingToFollow,
  copyFailed: m.hatsCopyFailed,
  hidden: m.refuseHatsAreHidden,
  off: m.refuseCursorlessIsOff,
  onlyLit: m.hatsPhoneOnlyLit,
} as const;

export function notice(name: string): string {
  const words = NOTICES[name as keyof typeof NOTICES];
  return words ? words() : "";
}

/** The phone's language, which every sentence is worded in from then on. */
export const language: (tag: string) => void = setCurrentLanguage;
