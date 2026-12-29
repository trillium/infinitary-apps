import type { CursorlessEngineSettings } from "@shared/cursorlessEngine";
import {
  DEFAULT_HAT_STABILITY,
  type HatStabilityChoice,
  type HatsSettings,
  hatStyleMap,
} from "@shared/hats";
import { useCardVisual } from "../cards/cardVisual";
import {
  HatStability,
  Position,
  Range,
  type TextEditor,
  type Token,
  type TokenHat,
} from "../cursorless/lib-common/index";
import { DisabledTalonSpokenForms } from "../cursorless/lib-engine/disabledComponents/DisabledTalonSpokenForms";
import {
  TokenGraphemeSplitter,
  UNKNOWN,
} from "../cursorless/lib-engine/tokenGraphemeSplitter/tokenGraphemeSplitter";
import { tokenize } from "../cursorless/lib-engine/tokenizer/index";
import { allocateHats } from "../cursorless/lib-engine/util/allocateHats";
import type { SharedRanking } from "../cursorless/lib-engine/util/allocateHats/getRankedTokens";
import { type HatLine, type HatScan, offsetIn, pointIn } from "./hatTargets";
import { BoxEditor, type EditLogEntry, WindowEditor } from "./windowEditor";
import { forgetHighlights, redrawHighlights } from "./windowFlash";
import { type WindowEditors, WindowIde } from "./windowIde";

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

/** Cursorless's own stability for each choice of Settings' Hat stability row. */
const HAT_STABILITY: Record<HatStabilityChoice, HatStability> = {
  greedy: HatStability.greedy,
  balanced: HatStability.balanced,
  stable: HatStability.stable,
};

/** The IDE the allocator and the engine share (`windowIde.ts`). */
export const windowIde = new WindowIde();
const splitter = new TokenGraphemeSplitter(windowIde, new DisabledTalonSpokenForms());

/**
 * Gives the engine Settings' word separators as its own configuration, which
 * its tokenizer reads, so a spoken command finds the same words the hats sit
 * on. Separators already set are left alone: each change tells the engine's
 * configuration listeners.
 */
export function configureEngine(settings: CursorlessEngineSettings): void {
  const configuration = windowIde.configuration;
  const separators = configuration.getOwnConfiguration("wordSeparators");
  if (
    separators.length !== settings.wordSeparators.length ||
    separators.some((separator, index) => separator !== settings.wordSeparators[index])
  ) {
    configuration.mockConfiguration("wordSeparators", [...settings.wordSeparators]);
  }
}

/** The previous allocation, which the engine keeps hats stable against. */
let previous: readonly TokenHat[] = [];

/**
 * The hats of words that left the scan a moment ago, newest last. A layer
 * such as command search covers the window's words while it is open, so
 * they leave the scan, and when it closes they would be handed hats afresh;
 * a word that comes back offers its old hat again, as an editor's words keep
 * theirs under VS Code's command palette (docs/hats.md, "Allocation").
 * `text` is a text box's text when its hat left, the text the hat's offsets
 * count in. `PARKED_MS` is longer than a person spends in command search.
 */
type Parked = { hat: TokenHat; at: number; text: string | undefined };
let parked: Parked[] = [];
const PARKED_MS = 30_000;

/**
 * Each page line has a slot, a number that belongs to the line itself,
 * the run of a paragraph, bullet or row it came from (or a card page's own numbering) plus where in it the line starts, never to its
 * place among the lines in view. The engine recognises a word's old hat by the
 * word's offsets, which scrolling, or text above changing, moves; so before
 * each allocation the old hats move with their lines' slots (`movedWithLines`).
 * When the owner's text changes the slots of the lines after the edit follow
 * their lines to their new starts (`carried`). A text box has no slots, and its
 * old hats move by its edit (`movedByEdit`).
 */
type Kept = { text: string; slots: Map<number, number> };
let kept = new WeakMap<object, Kept>();
let slots = 0;

export function forgetHats(): void {
  previous = [];
  parked = [];
  latest = null;
  kept = new WeakMap();
  slots = 0;
  history = [];
  boxTexts = new Map();
  forgetHighlights();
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

/** The hats whose token was a word that only names an empty box, in the allocator's own terms (`nameEmptyBoxes`). */
const hintHats = new WeakSet<TokenHat>();

/** The text of each box when its hats were last allocated, to find where an edit has since been. */
let boxTexts = new Map<string, string>();

/**
 * What changed between two texts of one box: the unchanged start and end, how
 * much the length moved, and the text now. The end is measured without
 * stopping at the start, so a word that moved as a whole, as when a new word is
 * typed before it, is inside the unchanged end even when the two edges overlap.
 */
function differenceOf(before: string, now: string) {
  const shortest = Math.min(before.length, now.length);
  let prefix = 0;
  while (prefix < shortest && before[prefix] === now[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < shortest && before[before.length - 1 - suffix] === now[now.length - 1 - suffix])
    suffix += 1;
  let places: Set<string> | undefined;
  return {
    prefix,
    suffix,
    shift: now.length - before.length,
    beforeLength: before.length,
    places: () => {
      places ??= tokenPlaces(now);
      return places;
    },
  };
}

/** The places the engine's tokenizer finds words in a text, as "start:end". */
function tokenPlaces(text: string): Set<string> {
  const places = tokenize(windowIde, text, "plaintext", (match) => {
    const start = match.index ?? 0;
    return `${start}:${start + match[0].length}`;
  });
  return new Set(places);
}

/**
 * Where a hat's word is in the box's text of now, given the text it had when
 * the hat was placed; null when the edit reached the word or typing joined
 * onto it ("beta" typed into "betamax" is another word). The word may be
 * known by the place at the unchanged start or the one at the unchanged end;
 * the one the engine's own tokenizer finds a word at is the word.
 */
function carriedOffsets(
  offsets: { start: number; end: number },
  change: ReturnType<typeof differenceOf>,
): { start: number; end: number } | null {
  // An empty box's hat names the box's empty spot, which stays while the box stays empty.
  if (offsets.start === offsets.end)
    return change.beforeLength === 0 && change.shift === 0 ? offsets : null;
  const candidates: { start: number; end: number }[] = [];
  if (offsets.end <= change.prefix) candidates.push(offsets);
  if (offsets.start >= change.beforeLength - change.suffix)
    candidates.push({ start: offsets.start + change.shift, end: offsets.end + change.shift });
  if (candidates.length === 0) return null;
  const places = change.places();
  return candidates.find((at) => places.has(`${at.start}:${at.end}`)) ?? null;
}

/**
 * A box's hats moved over what one command wrote in it, one write at a time:
 * a word the write reached loses its hat, and one between two writes of a
 * single command, as in a move or a swap, keeps its own.
 */
export function hatsPastEdits(
  hats: readonly TokenHat[],
  edits: readonly EditLogEntry[],
): readonly TokenHat[] {
  return hats.flatMap((hat) => {
    const editor = hat.token.editor;
    if (!(editor instanceof BoxEditor)) return [hat];
    let { start, end } = hat.token.offsets;
    for (const entry of edits) {
      if (entry.box !== editor.id) continue;
      let shift = 0;
      for (const span of entry.spans) {
        if (span.start < end && span.end > start) return [];
        if (span.start === span.end && span.start > start && span.start < end) return [];
        if (span.end <= start) shift += span.length - (span.end - span.start);
      }
      start += shift;
      end += shift;
    }
    return [{ ...hat, token: { ...hat.token, offsets: { start, end } } }];
  });
}

/** The old hats of a box whose text changed, moved by the edit; a word the edit reached loses its hat. */
function movedByEdit(old: readonly TokenHat[], boxes: readonly BoxEditor[]): readonly TokenHat[] {
  let hats = old;
  for (const box of boxes) {
    const before = boxTexts.get(box.id);
    const now = box.document.text;
    boxTexts.set(box.id, now);
    if (before === undefined || before === now) continue;
    const change = differenceOf(before, now);
    hats = hats.flatMap((hat) => {
      if (hat.token.editor.id !== box.id) return [hat];
      // A hint's hat belongs to the box while it is empty; text typed in ends it.
      if (hintHats.has(hat)) return [];
      const offsets = carriedOffsets(hat.token.offsets, change);
      return offsets ? [{ ...hat, token: { ...hat.token, offsets } }] : [];
    });
  }
  return hats;
}

/** The old hats of the page, its cards' and panels' pages and its blocks of code at the offsets their words have now; a word whose line left the view loses its hat. */
function movedWithLines(
  old: readonly TokenHat[],
  editors: readonly WindowEditor[],
): readonly TokenHat[] {
  const byId = new Map(
    editors.map(({ id, slots, document }) => [
      id,
      { document, lineOf: new Map(slots.map((slot, line) => [slot, line])) },
    ]),
  );
  return old.flatMap((hat) => {
    const { editor: before, range } = hat.token;
    if (!(before instanceof WindowEditor)) return [hat];
    const now = byId.get(before.id);
    const line = now?.lineOf.get(before.slots[range.start.line] ?? -1);
    if (!now || line === undefined) return [];
    const offsets = {
      start: now.document.offsetAt(new Position(line, range.start.character)),
      end: now.document.offsetAt(new Position(line, range.end.character)),
    };
    return [{ ...hat, token: { ...hat.token, offsets } }];
  });
}

/** The text of each box now, which a later command carries hats from. */
export function textsOf(boxes: readonly BoxEditor[]): ReadonlyMap<string, string> {
  return new Map(boxes.map((box) => [box.id, box.document.text]));
}

/**
 * A placement's hats as the window's text reads now: a hat in a message box
 * moves with the box's text since the placement was drawn, onto the box's
 * editor of now, and a hat whose word the change reached is dropped. Page hats
 * stay as they are; their editor refuses a word that moved.
 */
export function hatsCarriedToNow(
  placement: Pick<Placement, "hats" | "texts">,
  boxes: readonly BoxEditor[],
): readonly TokenHat[] {
  const byId = new Map(boxes.map((box) => [box.id, box]));
  return placement.hats.flatMap((hat) => {
    const old = hat.token.editor;
    if (!(old instanceof BoxEditor)) return [hat];
    const box = byId.get(old.id);
    const before = placement.texts.get(old.id);
    if (!box || before === undefined) return [];
    const offsets = carriedOffsets(hat.token.offsets, differenceOf(before, box.document.text));
    if (!offsets) return [];
    const start = box.document.positionAt(offsets.start);
    const end = box.document.positionAt(offsets.end);
    const inWord = hat.hatRange.start.character - hat.token.range.start.character;
    const width = hat.hatRange.end.character - hat.hatRange.start.character;
    return [
      {
        ...hat,
        token: { ...hat.token, editor: box, offsets, range: new Range(start, end) },
        hatRange: new Range(
          start.line,
          start.character + inWord,
          start.line,
          start.character + inWord + width,
        ),
      },
    ];
  });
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

const codeIds = new WeakMap<object, string>();
let codeIdsMade = 0;

/** A block of code keeps one editor id while the page changes, so its hats keep their names. */
function codeEditorId(block: object): string {
  let id = codeIds.get(block);
  if (!id) {
    id = `code:${codeIdsMade++}`;
    codeIds.set(block, id);
  }
  return id;
}

const frameIds = new WeakMap<object, string>();
let frameIdsMade = 0;

/** A card's or panel's page keeps one editor id while its frame stays, so its hats keep their names. */
function frameEditorId(frame: object): string {
  let id = frameIds.get(frame);
  if (!id) {
    id = `frame:${frameIdsMade++}`;
    frameIds.set(frame, id);
  }
  return id;
}

/** The first word the engine's tokenizer finds in the words that name a box, or null when it finds none. */
function firstWordSpan(text: string): { from: number; to: number } | null {
  const found = tokenize(windowIde, text, "plaintext", (match) => {
    const from = match.index ?? 0;
    return { from, to: from + match[0].length, word: match[0] };
  }).find((one) => /[\p{L}\p{N}]/u.test(one.word));
  return found ? { from: found.from, to: found.to } : null;
}

type Field = HTMLTextAreaElement | HTMLInputElement;
const boxEditors = new WeakMap<Field, BoxEditor>();

/**
 * Where the cursor is among the window's read-only lines, which hats are ranked from as
 * VS Code ranks them from an editor's cursor: in the card or panel that holds
 * focus, where its page said its caret, selection or card cursor is; otherwise
 * the window's own selection. Null while a text box of the window holds focus,
 * which ranks from its own caret, or when no line holds the cursor.
 */
function cursorIn(lines: readonly HatLine[]): Position | null {
  if (typeof document === "undefined") return null;
  const focused = document.activeElement;
  const frame = focused instanceof HTMLIFrameElement ? focused : cardCursorFrame(focused);
  if (frame) {
    const index = lines.findIndex(
      (line) => line.inFrame?.frame === frame && line.inFrame.cursor !== undefined,
    );
    const at = lines[index]?.inFrame?.cursor;
    return at === undefined ? null : new Position(index, at);
  }
  if (focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement) return null;
  const selection = window.getSelection();
  const node = selection?.focusNode;
  if (!selection || !node) return null;
  for (const [index, line] of lines.entries()) {
    if (line.inFrame) continue;
    const at = offsetIn(line, node, selection.focusOffset);
    if (at !== null) return new Position(index, at);
  }
  return null;
}

/**
 * The body a card's cursor is drawn in, while focus stays on the card or its
 * body around that frame, as the cursor keeps it (`cards/cardVisual.ts`).
 */
function cardCursorFrame(focused: Element | null): HTMLIFrameElement | null {
  const { frame, mode } = useCardVisual.getState();
  return mode === "cursor" && frame && focused?.contains(frame) ? frame : null;
}

/** Where a text box's cursor is: the end its selection was made toward, as VS Code's `active`. */
function caretOf(field: Field): number | null {
  const start = field.selectionStart;
  const end = field.selectionEnd;
  if (start === null || end === null) return null;
  return field.selectionDirection === "backward" ? start : end;
}

/**
 * The window's text as the editors Cursorless's allocator ranks tokens in and
 * its commands run on: the window's own read-only prose as one, each card's or
 * panel's page as one of its own, each block of code as one of its own, and each text box
 * over its whole value, a message box that holds nothing yet included, so a
 * command can write into it. A box keeps its editor while its text stays, so a
 * phrase's later commands read the document the earlier ones edited.
 */
function editorsOf(lines: readonly HatLine[], at: { x: number; y: number }): WindowEditors {
  // An empty box wears one hat, over the first word of what names it.
  for (const line of lines) if (line.empty) line.shown = firstWordSpan(line.text);
  const round = new Set<object>();
  const readOnly = lines.filter((line) => !line.field);
  const slotted = new Map(readOnly.map((line) => [line, slotFor(line, round)]));
  // Lines run down the window whatever column they are in, so one document over every line would put the words drawn
  // beside a page's or a block's lines between them: a block of code is a file of its own, which its language's scopes
  // read alone, and a card's or panel's page is a document of its own, which its frame draws apart from the window.
  const blocks = new Map<object, HatLine[]>();
  const framed = new Map<object, HatLine[]>();
  for (const line of readOnly)
    if (line.code) blocks.set(line.code.block, [...(blocks.get(line.code.block) ?? []), line]);
    else if (line.inFrame)
      framed.set(line.inFrame.frame, [...(framed.get(line.inFrame.frame) ?? []), line]);
  // A take in a page runs in the page's own order, so its editor keeps that order and not the one down the window:
  // a body in two columns draws its second column's lines at the heights of its first's.
  for (const own of framed.values())
    own.sort((a, b) => (a.inFrame?.index ?? 0) - (b.inFrame?.index ?? 0));
  const pageLines = readOnly.filter((line) => !line.code && !line.inFrame);
  // A take over several lines of the window's own text selects in the page, across the editors its lines are split into.
  const windowOwn = readOnly.filter((line) => !line.inFrame);
  const slotsOf = (own: readonly HatLine[]) => own.map((line) => slotted.get(line) ?? 0);
  const distanceTo = (line: HatLine) => (line.left - at.x) ** 2 + (line.top - at.y) ** 2;
  const nearestOf = (own: readonly HatLine[]) =>
    own.reduce(
      (best, line, index) => (distanceTo(line) < distanceTo(own[best] ?? line) ? index : best),
      0,
    );
  // An empty box is a hat's target, never where a cursor command lands when focus is elsewhere.
  let nearestLine: HatLine | undefined;
  for (const line of lines)
    if (!line.empty && (!nearestLine || distanceTo(line) < distanceTo(nearestLine)))
      nearestLine = line;
  // The cursor's place among the read-only lines, which the page, a card's or panel's page or a block of code holds.
  const cursorAt = cursorIn(readOnly);
  const cursorLine = cursorAt ? readOnly[cursorAt.line] : undefined;
  const cursorFor = (own: readonly HatLine[]): Position | undefined => {
    const index = cursorLine ? own.indexOf(cursorLine) : -1;
    return cursorAt && index >= 0 ? new Position(index, cursorAt.character) : undefined;
  };
  const page = pageLines.length
    ? new WindowEditor(
        pageLines,
        slotsOf(pageLines),
        nearestOf(pageLines),
        "window",
        "plaintext",
        windowOwn,
        cursorFor(pageLines),
      )
    : null;
  const frames = [...framed].map(
    ([frame, own]) =>
      new WindowEditor(
        own,
        slotsOf(own),
        nearestOf(own),
        frameEditorId(frame),
        "plaintext",
        own,
        cursorFor(own),
      ),
  );
  const code = [...blocks].map(
    ([block, own]) =>
      new WindowEditor(
        own,
        slotsOf(own),
        nearestOf(own),
        codeEditorId(block),
        own[0]?.code?.language ?? "plaintext",
        windowOwn,
        cursorFor(own),
      ),
  );
  const byBox = new Map<Field, HatLine[]>();
  for (const line of lines)
    if (line.field) byBox.set(line.field, [...(byBox.get(line.field) ?? []), line]);
  if (typeof document !== "undefined")
    for (const box of document.querySelectorAll<HTMLTextAreaElement>(
      "textarea[data-composer-field]",
    ))
      if (!byBox.has(box) && box.getClientRects().length > 0) byBox.set(box, []);
  const boxes = [...byBox].map(([field, scanned]) => {
    let editor = boxEditors.get(field);
    if (!editor?.current) {
      editor = new BoxEditor(field, (event) => windowIde.emitDidChangeTextDocument(event));
      boxEditors.set(field, editor);
    }
    const near = scanned.reduce<HatLine | undefined>(
      (best, line) => (!best || distanceTo(line) < distanceTo(best) ? line : best),
      undefined,
    );
    const focused = typeof document !== "undefined" && document.activeElement === field;
    editor.place(scanned, near?.ownerBase ?? null, focused ? caretOf(field) : null);
    return editor;
  });
  const anchor = readOnly.reduce<HatLine | undefined>(
    (best, line) => (line.inFrame || (best && distanceTo(line) >= distanceTo(best)) ? best : line),
    undefined,
  );
  // A command's cursor stays on the window's own text, a block of code in it included, never on a card's page.
  const inBlock = anchor?.code
    ? code.find((editor) => editor.id === codeEditorId(anchor.code?.block ?? {}))
    : undefined;
  const reading = [...(page ? [page] : []), ...frames, ...code];
  // A cursor on a card's or panel's prose leaves a command in the window's page, as above; one in a block stays there.
  const withCursor = cursorLine
    ? ((cursorLine.inFrame && !cursorLine.code ? page : null) ??
      reading.find((editor) => editor.lines.includes(cursorLine)))
    : undefined;
  // The editor the cursor is in comes first, as VS Code's active editor does
  // and as the IDE answers a command (`windowIde.ts`): the text box that holds
  // focus, or the page or block of code its cursor is in, in a card's page or
  // the window's text. A focused box that holds text and shows none of it does
  // not come first: its words wear no hats, so ranked first they would take the
  // cheapest hats from the words on screen. Nor does an empty one, whose hint
  // or name is not its text and would take them too.
  const nearest: TextEditor | undefined =
    boxes.find(
      (box) =>
        typeof document !== "undefined" &&
        document.activeElement === box.field &&
        (byBox.get(box.field)?.some((line) => !line.empty) ?? false),
    ) ??
    withCursor ??
    (nearestLine?.field
      ? boxes.find((box) => box.field === nearestLine?.field)
      : (inBlock ?? page)) ??
    page ??
    boxes[0];
  // The page, its cards' and panels' pages, its blocks of code and the window's empty boxes, whose hint or name is a line
  // of the page, are one column of text to a person, so their words rank by distance down it from the cursor, and words
  // as far away rank in reading order, as one editor's words rank from its cursor (`getTokenComparator`). A box's own
  // editor would rank after every word of the page.
  const hintBoxes = boxes.filter((box) => box.emptyLine !== undefined);
  const order = new Map(
    lines.filter((line) => !line.field || line.empty).map((line, index) => [line, index]),
  );
  const lineOf = (token: Token) =>
    order.get(
      token.editor instanceof BoxEditor
        ? (token.editor.emptyLine as HatLine)
        : ((token.editor as WindowEditor).lines[token.range.start.line] as HatLine),
    ) ?? 0;
  const from = cursorLine ?? anchor;
  const away = from ? (order.get(from) ?? 0) : 0;
  const column = cursorAt?.character ?? 0;
  const sharedRanking: SharedRanking | undefined =
    reading.length > 0 && reading.length + hintBoxes.length > 1
      ? {
          editors: [...reading, ...hintBoxes],
          compare: (a, b) =>
            Math.abs(lineOf(a) - away) - Math.abs(lineOf(b) - away) ||
            Math.abs(a.range.start.character - column) -
              Math.abs(b.range.start.character - column) ||
            lineOf(a) - lineOf(b),
        }
      : undefined;
  return {
    page,
    frames,
    code,
    boxes,
    nearest: nearest ?? new WindowEditor([], [], 0),
    sharedRanking,
  };
}

/** Editors over the lines with no hats, for a command that names text without one. */
export function editorsOver(
  lines: readonly HatLine[],
  at: { x: number; y: number },
): WindowEditors {
  const editors = editorsOf(lines, at);
  goLive(editors);
  windowIde.setEditors(editors);
  return editors;
}

function goLive(editors: WindowEditors): void {
  editors.page?.goLive();
  for (const one of editors.frames ?? []) one.goLive();
  for (const one of editors.code ?? []) one.goLive();
  for (const box of editors.boxes) box.goLive();
}

type Placement = {
  editors: WindowEditors;
  hats: readonly TokenHat[];
  /** Each box's text when the placement was drawn, which its hats' offsets are in. */
  texts: ReadonlyMap<string, string>;
};

/** The editors and hats the last allocation made, which a spoken command names (`latestPlacement`). */
let latest: Placement | null = null;
/** How long a placement stays after a newer one, for a phrase that began before it was drawn over. */
const HISTORY_MS = 30_000;
let history: { at: number; placement: Placement }[] = [];

export function latestPlacement(): Placement | null {
  return latest;
}

/** What the overlay had drawn at a moment: the last placement drawn at or before it, null when it had drawn none. */
export function placementAt(time: number): Placement | null {
  let found: Placement | null = null;
  for (const entry of history) if (entry.at <= time) found = entry.placement;
  return found;
}

function remember(placement: Placement | null): void {
  latest = placement;
  if (!placement) return;
  const now = Date.now();
  history.push({ at: now, placement });
  // The newest placement older than the window stays: nothing has been drawn since.
  const recent = history.filter((entry) => entry.at >= now - HISTORY_MS);
  const older = history.filter((entry) => entry.at < now - HISTORY_MS).slice(-1);
  history = [...older, ...recent];
}

/**
 * Whether an old hat's word is drawn this round: the slot of its line is in
 * its editor of now, or its text box shows. A page line keeps its slot while
 * it is gone (`slotFor`), so a hat finds its word again when it comes back.
 */
function wordsHere(
  reading: readonly WindowEditor[],
  visible: readonly TextEditor[],
): (hat: TokenHat) => boolean {
  const slotsOf = new Map(reading.map((editor) => [editor.id, new Set(editor.slots)]));
  const shown = new Set(visible.map((editor) => editor.id));
  return (hat) => {
    const editor = hat.token.editor;
    if (editor instanceof WindowEditor)
      return slotsOf.get(editor.id)?.has(editor.slots[hat.token.range.start.line] ?? -1) === true;
    return editor instanceof BoxEditor ? shown.has(editor.id) : true;
  };
}

/**
 * The parked hats the words that came back may take again: a hat a word
 * still on screen wears stays with it, of two words that wore the same hat
 * the one that left last wore it last, and a text box's hat stays behind
 * once the box's text has changed, since its offsets no longer reach its word.
 */
function reclaimable(stayed: readonly TokenHat[], returning: readonly Parked[]): TokenHat[] {
  const nameOf = (hat: TokenHat) => `${hat.hatStyle} ${hat.grapheme}`;
  const worn = new Set(stayed.map(nameOf));
  const back: TokenHat[] = [];
  for (const { hat, text } of [...returning].reverse()) {
    if (worn.has(nameOf(hat)) || text !== boxTexts.get(hat.token.editor.id)) continue;
    worn.add(nameOf(hat));
    back.push(hat);
  }
  return back;
}

/**
 * Allocates hats over the lines with Cursorless's own allocator, near `at`
 * first, and remembers them so the next allocation keeps each word's hat.
 * An `interim` allocation is drawn while the cards' and panels' pages are
 * still being read, so it lacks their words; it leaves the hats the next
 * allocation keeps stable against as they were, or a window word back from
 * under command search could take a page word's parked hat before that word
 * is read, and the page word would lose it.
 */
export function allocateOver(
  lines: readonly HatLine[],
  settings: HatsSettings,
  at: { x: number; y: number },
  interim = false,
): readonly TokenHat[] {
  const now = Date.now();
  const park = (hats: readonly TokenHat[]): Parked[] =>
    hats.map((hat) => ({ hat, at: now, text: boxTexts.get(hat.token.editor.id) }));
  parked = parked.filter((entry) => now - entry.at < PARKED_MS);
  const held = interim ? { previous, parked, boxTexts: new Map(boxTexts) } : null;
  if (lines.length === 0) {
    if (!held) {
      parked.push(...park(previous));
      previous = [];
    }
    remember(null);
    return [];
  }
  const editors = editorsOf(lines, at);
  windowIde.setEditors(editors);
  // A box that holds text and shows none of it is an editor a command can write in, with no hats.
  const visible = windowIde.visibleTextEditors.filter(
    (editor) => !(editor instanceof BoxEditor && editor.hidden),
  );
  const reading = [
    ...(editors.page ? [editors.page] : []),
    ...(editors.frames ?? []),
    ...(editors.code ?? []),
  ];
  const here = wordsHere(reading, visible);
  const stayed = previous.filter(here);
  // Read before `movedByEdit` moves each box's text on to this round's.
  const back = reclaimable(
    stayed,
    parked.filter((entry) => here(entry.hat)),
  );
  parked = [
    ...parked.filter((entry) => !here(entry.hat)),
    ...park(previous.filter((hat) => !here(hat))),
  ];
  // The old hats' offsets count the names of empty boxes as the allocator read them, so they move with the names shown.
  for (const editor of reading) editor.expose(true);
  let old: readonly TokenHat[];
  try {
    old = movedWithLines(movedByEdit([...stayed, ...back], editors.boxes), reading);
  } finally {
    for (const editor of reading) editor.expose(false);
  }
  // The words that name empty boxes are tokens only while the engine allocates over them.
  exposeNames(editors, true);
  try {
    previous = allocateHats({
      ide: windowIde,
      tokenGraphemeSplitter: splitter,
      enabledHatStyles: hatStyleMap(settings),
      forceTokenHats: undefined,
      oldTokenHats: old,
      hatStability: HAT_STABILITY[settings.stability ?? DEFAULT_HAT_STABILITY],
      activeTextEditor: editors.nearest,
      visibleTextEditors: visible,
      sharedRanking: editors.sharedRanking,
    });
  } finally {
    exposeNames(editors, false);
  }
  goLive(editors);
  const named = nameEmptyBoxes(previous);
  remember({
    editors,
    hats: named,
    texts: new Map(editors.boxes.map((box) => [box.id, box.document.text])),
  });
  redrawHighlights();
  if (held) ({ previous, parked, boxTexts } = held);
  return named;
}

function exposeNames(editors: WindowEditors, on: boolean): void {
  editors.page?.expose(on);
  for (const one of editors.frames ?? []) one.expose(on);
  for (const box of editors.boxes) box.expose(on);
}

/**
 * A hat over the words that name an empty box is a hat on the box's empty spot
 * (docs/hats.md, "Empty boxes"): its token is the zero-width range at the start
 * of the box's document, so a command that takes it puts the cursor there and a
 * copy of it gives nothing. The allocator keeps the named word as its own token
 * between rounds, so a hat stays on its letter.
 */
function nameEmptyBoxes(hats: readonly TokenHat[]): readonly TokenHat[] {
  return hats.map((hat) => {
    const editor = hat.token.editor;
    const empty =
      editor instanceof BoxEditor
        ? editor.emptyLine !== undefined
        : editor instanceof WindowEditor && editor.isEmptyLine(hat.token.range.start.line);
    if (!empty) return hat;
    hintHats.add(hat);
    const spot = hat.token.range.start;
    return {
      ...hat,
      token: {
        ...hat.token,
        text: "",
        range: new Range(spot, spot),
        offsets: { start: hat.token.offsets.start, end: hat.token.offsets.start },
      },
    };
  });
}

/**
 * Places hats over the scanned lines and measures where each sits in the
 * window. Hats whose character is not one a person can type (Cursorless's
 * unknown grapheme) are left off, since no key names them. A hat on a card's
 * page is returned apart, for that page to measure (`hatFrames.ts`).
 */
export function placeAllHats(
  lines: readonly HatLine[],
  settings: HatsSettings,
  at: { x: number; y: number },
  interim = false,
): { placed: PlacedHat[]; framed: FramedHat[] } {
  const hats = allocateOver(lines, settings, at, interim);
  const range = document.createRange();
  const placed: PlacedHat[] = [];
  const framed: FramedHat[] = [];
  for (const hat of hats) {
    if (hat.grapheme === UNKNOWN) continue;
    const editor = hat.token.editor;
    const line =
      editor instanceof BoxEditor
        ? editor.hatLine(hat.hatRange.start.line)
        : editor instanceof WindowEditor
          ? editor.lines[hat.hatRange.start.line]
          : undefined;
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
    placed.push(placedHat(hat, line, rect.left + rect.width / 2, rect.top, line.fontPx));
  }
  return { placed, framed };
}

/** The hats of the window's own text, placed and measured. */
export function placeHats(
  scan: HatScan,
  settings: HatsSettings,
  at: { x: number; y: number },
): PlacedHat[] {
  return placeAllHats(scan.lines, settings, at).placed;
}

export function placedHat(
  hat: TokenHat,
  line: HatLine,
  x: number,
  y: number,
  fontPx: number,
): PlacedHat {
  const from = hat.token.range.start.character;
  const { editor, offsets, range } = hat.token;
  // A page word's offsets move as lines above it come into view; its line's slot does not.
  const place =
    editor instanceof WindowEditor
      ? `${editor.slots[range.start.line]}:${from}:${range.end.character}`
      : `${offsets.start}:${offsets.end}`;
  return {
    id: `${editor.id}:${place}`,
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
