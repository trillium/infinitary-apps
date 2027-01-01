import { DEFAULT_HAT_WRITES } from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import { URI } from "vscode-uri";
import { projectFocus } from "../app/projectFocus";
import { bringIntoView, type RevealBlock } from "../cards/cardFind";
import { InMemoryTextDocument } from "../cursorless/lib-common/ide/inMemoryTextEditor/InMemoryTextDocument";
import {
  type Edit,
  type EditableTextEditor,
  type GeneralizedRange,
  Position,
  Range,
  type RevealLineAt,
  Selection,
  type SetSelectionsOpts,
  type TextDocument,
  type TextDocumentChangeEvent,
  type TextEditor,
} from "../cursorless/lib-common/index";
import { parseAndFillOutAction } from "../cursorless/lib-engine/customCommandGrammar/parseAndFillOutAction";
import {
  Placeholder,
  SnippetParser,
} from "../cursorless/lib-engine/snippets/vendor/vscodeSnippet/snippetParser";
import { giveFocusBack } from "../plugins/frames/frameFocus";
import { cursorCharacter, markCardWords } from "./cardTake";
import { NOT_IN_WINDOW, ONE_SELECTION_WORDS } from "./cursorlessSupport";
import { controlAround, pressControlAround } from "./doorPress";
import { editAnyBox } from "./fork_editBox";
import { isEntryBox, isSecretBox } from "./fork_emptyBoxes";
import { ownRefusalOf } from "./fork_ownRefusal";
import {
  actOnCardLine,
  type CardActResult,
  type CardBoxes,
  cardRectsInWindow,
  measureCardLine,
} from "./frameActs";
import {
  annotateFrame,
  foldAtTarget,
  hoverAtTarget,
  projectOfTarget,
  referenceAtTarget,
  runOnTarget,
} from "./hatActionMap";
import { hatsView } from "./hatsState";
import { type HatTarget, hatTarget } from "./hatTarget";
import {
  edgeIn,
  elementAt,
  fieldSight,
  type HatLine,
  lineMoved,
  mirrorOf,
  offsetIn,
  pointIn,
} from "./hatTargets";
import { WindowDocument } from "./windowDocument";
import { before, type Point, type TakenPart, takenParts } from "./windowTake";

export { NOT_IN_WINDOW, ONE_SELECTION_WORDS } from "./cursorlessSupport";
export const CURSOR_NAMED_ANOTHER_WAY = () => NOT_IN_WINDOW(m.hatsWhatCursor());
export const NOTHING_TO_FOLLOW = () => m.hatsAnswerNothingToFollow();
export const NOT_AVAILABLE = () => m.hatsAnswerNotAvailable();
export const READ_ONLY_WORDS = () => m.hatsAnswerReadOnly();
export const MOVED_WORDS = () => m.hatsAnswerMoved();
export const CARD_PAGE_WORDS = () => m.hatsAnswerCardPage();
export const NO_CARET_WORDS = () => m.hatsAnswerNoCaret();
export const BOX_TWO_STEPS_WORDS = () => m.hatsAnswerBoxTwoSteps();
export const SECRET_BOX_WORDS = () => m.hatsAnswerSecretBox();

/** The card frames a Talon edit of the running command changed, which a focusing selection then returns focus to (the page restores the caret). */
const cardsEdited = new Set<HTMLIFrameElement>();

type Field = HTMLTextAreaElement | HTMLInputElement;

/** The element that held focus when the running command began, set by the door (`runCommandServerRequest`). */
let commandStart: Element | null = null;
/** The element a window command of the running command moved focus to (a box, button, card or menu), which keeps it. */
let openedBox: Element | null = null;
/** Whether the running command leaves one cursor per target after it edits, which the window cannot hold. */
let oneCursorCommand = false;

/** The actions that edit and then place one cursor on each target (`Clear`, `EditNew`, and `InsertSnippet`, which runs `EditNew`). */
const CURSOR_PER_TARGET = new Set([
  "clearAndSetSelection",
  "editNew",
  "editNewLineAfter",
  "editNewLineBefore",
  "insertSnippet",
]);

/**
 * While focus is in a box the engine does not edit, the active editor is an empty
 * one that refuses edits (`WindowIde.activeTextEditor`). A command that names the
 * cursor in a way the fallback does not cover is refused here in words, so the
 * engine does not answer it with that editor's bare read-only error.
 */
export function cursorNamedAnotherWay(command: unknown): boolean {
  const focused = typeof document === "undefined" ? null : document.activeElement;
  if (!focusIsOther(focused)) return false;
  const action = (command as { action?: unknown } | null)?.action;
  if (!action || typeof action !== "object") return false;
  return usesCursorOutsideFallback(action as Record<string, unknown>);
}

function usesCursorOutsideFallback(action: Record<string, unknown>): boolean {
  switch (action.name) {
    case "replace":
    case "replaceWithTarget":
    case "moveToTarget":
    case "pasteFromClipboard":
      return destinationNamesCursorAnotherWay(action.destination);
    case "callAsFunction":
      return !targetIsSelection(action.argument) && containsCursor(action.argument);
    case "wrapWithPairedDelimiter":
    case "rewrapWithPairedDelimiter":
      return !targetIsSelection(action.target) && containsCursor(action.target);
    default:
      return !targetIsSelection(action.target) && containsCursor(action.target ?? action);
  }
}

function destinationNamesCursorAnotherWay(destination: unknown): boolean {
  if (!destination || typeof destination !== "object") return false;
  const described = destination as {
    type?: string;
    destinations?: unknown[];
    insertionMode?: string;
    target?: unknown;
  };
  if (described.type === "list") {
    return (described.destinations ?? []).some(destinationNamesCursorAnotherWay);
  }
  if (described.type === "implicit") return false;
  if (
    described.type === "primitive" &&
    described.insertionMode === "to" &&
    targetIsSelection(described.target)
  ) {
    return false;
  }
  return containsCursor(described.target ?? destination);
}

function targetIsSelection(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const described = target as { type?: string; mark?: { type?: string } | null };
  if (described.type === "implicit") return true;
  if (described.type === "primitive") {
    return described.mark == null || described.mark.type === "cursor";
  }
  return false;
}

function containsCursor(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(containsCursor);
  const node = value as { type?: string; mark?: { type?: string } | null };
  if (node.type === "implicit" || node.mark?.type === "cursor") return true;
  return Object.values(node).some(containsCursor);
}

/** The name of the action a Cursorless command asks for, in any version of its shape. */
export function actionNameOf(command: unknown): string | null {
  const action = (command as { action?: unknown } | null)?.action;
  if (typeof action === "string") return action;
  const name = (action as { name?: unknown } | null)?.name;
  if (name === "parsed") {
    // A custom command's action is written out as text, which names the action it runs.
    const { content, arguments: filled } = action as { content: string; arguments: unknown[] };
    try {
      // The grammar leaves the action's name as the token it read it from.
      const named: unknown = parseAndFillOutAction(content, filled).name;
      const word = (named as { value?: unknown } | null)?.value ?? named;
      return typeof word === "string" ? word : null;
    } catch {
      return null;
    }
  }
  return typeof name === "string" ? name : null;
}

/** The selection of the text box the running command began in, which a command that opens no box leaves it with. */
let startSelection: {
  start: number;
  end: number;
  direction: "forward" | "backward" | "none";
} | null = null;

/** The spans each message box was written over by the running command, in the box's text before that write. */
export type EditLogEntry = { box: string; spans: { start: number; end: number; length: number }[] };
let editLog: EditLogEntry[] = [];

/** What the last command wrote, which hats are carried over one write at a time. */
export function editsOfCommand(): readonly EditLogEntry[] {
  return editLog;
}

/**
 * The range the engine last selected as a command's target, until the command
 * ends: a custom word's id reads it, since a card's page keeps its own
 * selection and the window's selections never show it (`executeCommand`).
 */
let targeted: { editor: object; range: Range } | null = null;

/** The target the engine selected on `editor` in the running command, if it did. */
export function targetedOn(editor: object): Range | undefined {
  return targeted?.editor === editor ? targeted.range : undefined;
}

/** The window or message-box editor the engine selected the running command's target on, if it did. */
export function targetedEditor(): WindowEditor | BoxEditor | undefined {
  const editor = targeted?.editor;
  return editor instanceof WindowEditor || editor instanceof BoxEditor ? editor : undefined;
}

export function beginCommand(action: string | null = null): void {
  targeted = null;
  editLog = [];
  cardsEdited.clear();
  commandStart = document.activeElement;
  // A checkbox or radio button is a text box to isTextBox but has no selection to give back.
  startSelection =
    isTextBox(commandStart) && commandStart.selectionStart !== null
      ? {
          start: commandStart.selectionStart ?? 0,
          end: commandStart.selectionEnd ?? 0,
          direction: commandStart.selectionDirection ?? "none",
        }
      : null;
  openedBox = null;
  oneCursorCommand = action !== null && CURSOR_PER_TARGET.has(action);
}

/**
 * Gives the cursor back to the box the command began in, as the put-back
 * Cursorless asks for does when it reaches that box. A selection of another
 * editor focused another box or the page first, and that put-back is skipped.
 */
export function returnCursorToStart(): void {
  if (!(commandStart instanceof HTMLElement) || !commandStart.isConnected) return;
  if (openedBox !== null) return;
  if (document.activeElement !== commandStart) commandStart.focus();
  if (isTextBox(commandStart) && startSelection)
    commandStart.setSelectionRange(
      startSelection.start,
      startSelection.end,
      startSelection.direction,
    );
}

export function endCommand(): void {
  cardsEdited.clear();
  commandStart = null;
  startSelection = null;
  openedBox = null;
  oneCursorCommand = false;
}

/** Said by the window command that moved focus to an element, a text box included: it keeps focus. */
export function noteBoxOpened(box: Element): void {
  openedBox = box;
}

export function isTextBox(element: Element | null): element is Field {
  return element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement;
}

/** A box a person types in. A checkbox, radio, button or file input is not one of these. */
export function isTextEntry(element: Element | null): element is Field {
  if (element instanceof HTMLTextAreaElement) return true;
  if (!(element instanceof HTMLInputElement)) return false;
  const type = element.type;
  return (
    type === "text" ||
    type === "search" ||
    type === "url" ||
    type === "tel" ||
    type === "email" ||
    type === "password" ||
    type === "number" ||
    type === "time" ||
    type === "datetime-local" ||
    type === "date" ||
    type === "month" ||
    type === "week" ||
    type === ""
  );
}

/**
 * Whether focus is a place the engine does not edit. The focus report, the active
 * editor and the refusal all use this, so they cannot disagree.
 * A message box is checked first because it is a text entry the engine does edit.
 * The browser page is checked last, so a checkbox on the page stays an editor and
 * one inside the browser page does not.
 */
export function focusIsOther(focused: Element | null): boolean {
  if (isMessageBox(focused instanceof HTMLTextAreaElement ? focused : null)) {
    return false;
  }
  if (isTextEntry(focused)) return true;
  if (
    focused instanceof HTMLIFrameElement &&
    focused.closest("[data-card-body], [data-side-panel]") !== null
  ) {
    return true;
  }
  if (focused instanceof Element && focused.closest("[data-browser-page]") !== null) {
    return true;
  }
  return false;
}

export function isMessageBox(field: Field | null): field is HTMLTextAreaElement {
  return field instanceof HTMLTextAreaElement && field.hasAttribute("data-composer-field");
}

/**
 * Whether a command may write in this box (docs/hats.md, "What a hat does").
 * A message or note box always; any other text box only under the answer
 * `every-box`; a secret box never. `two-steps` is a refusal that says how the
 * box is written instead: take its hat, then bring air.
 */
export function boxWriteRule(field: Field): "yes" | "secret" | "two-steps" {
  if (isMessageBox(field)) return "yes";
  if (isSecretBox(field)) return "secret";
  return (hatsView().settings.hatWrites ?? DEFAULT_HAT_WRITES) === "every-box" && isEntryBox(field)
    ? "yes"
    : "two-steps";
}

/** Puts a text box's selection where a command says; a box type with no selection keeps its focus alone. */
function selectIn(field: Field, start: number, end: number, direction?: "forward" | "backward") {
  try {
    field.setSelectionRange(start, end, direction);
  } catch {
    // An email or number box has no selection to set.
  }
}
/**
 * A command that moved focus to an element, such as one that opens a card's
 * note box or takes focus to a button, keeps it there. Cursorless puts the old
 * selection back after a command it ran for a hat's text, which would pull
 * focus back to where it began; so a selection that is only a restore, one
 * set without asking for focus, is left alone once focus has moved.
 */
function cursorStaysInOpenedBox(opts: SetSelectionsOpts | undefined): boolean {
  return opts?.focusEditor !== true && openedBox?.isConnected === true;
}

/**
 * Cursorless puts the old selection back after an action. The window holds
 * one selection, so a put-back reaches only the editor the command began in;
 * another editor's would move the cursor out of it. `owner` is the text box or
 * the card's frame the editor is the text of, null for the window's own text.
 * A card's or panel's page never gets one: its editor's selection is one the
 * window made up, which would put a caret at the start of the page's nearest line.
 */
function restoreElsewhere(
  opts: SetSelectionsOpts | undefined,
  owner: Field | HTMLIFrameElement | null,
): boolean {
  if (opts?.focusEditor === true) return false;
  if (owner instanceof HTMLIFrameElement) return true;
  if (commandStart === null) return false;
  return owner === null ? isTextBox(commandStart) : owner !== commandStart;
}

/** The top of the highest rectangle and the bottom of the lowest. */
function extentOf(rects: readonly DOMRect[]): [number, number] {
  return [
    Math.min(...rects.map((rect) => rect.top)),
    Math.max(...rects.map((rect) => rect.bottom)),
  ];
}

/** The rectangles of a range of characters laid out in a text node, as the page draws them. */
function rectsIn(node: Text, from: number, to: number): DOMRect[] {
  const range = document.createRange();
  range.setStart(node, from);
  range.setEnd(node, to);
  return [...range.getClientRects()];
}

/** The rectangles of characters `from` to `to` of a line of the window's own text, as the page draws them. */
function lineRects(line: HatLine, from: number, to: number): DOMRect[] {
  return line.segments.flatMap((piece) => {
    const a = Math.max(from, piece.at);
    const b = Math.min(to, piece.at + piece.to - piece.from);
    return b > a ? rectsIn(piece.node, piece.from + a - piece.at, piece.from + b - piece.at) : [];
  });
}

/** What both editors of the window share: the actions a window has no meaning for, and following a link. */
abstract class WindowEditorBase implements EditableTextEditor {
  abstract readonly id: string;
  readonly isActive = true;
  readonly options = { insertSpaces: true, tabSize: 4 };
  abstract readonly document: TextDocument;
  abstract readonly visibleRanges: Range[];
  abstract selections: Selection[];

  abstract setSelections(selections: Selection[], opts?: SetSelectionsOpts): Promise<void>;
  abstract edit(edits: Edit[]): Promise<boolean>;
  abstract insertSnippet(snippet: string, ranges?: Range[]): Promise<void>;
  /** The element a line sits in, which a reveal scrolls to and `follow` looks in for a link or a button. */
  protected abstract elementOf(line: number, character?: number): Element | undefined;
  /** Where the characters of a range are drawn now, for the flash and highlight. */
  abstract rectsOf(range: GeneralizedRange): DOMRect[];
  /** The line when it is a card's own page, which the page acts on itself (`actOnCardLine`). */
  protected cardLine(_line: number): HatLine | undefined {
    return undefined;
  }

  /**
   * Has the card's page act on characters `from` to `to` of a card line, and
   * answers the characters it acted on, or null when the line is not one. A
   * range with no characters acts on the line's first character, where a
   * reveal of a whole line points; a caret is the one act that takes a place
   * between characters.
   */
  protected async onCardPage(
    line: number,
    from: number,
    to: number,
    act: "take" | "follow" | "scroll" | "caret",
    block?: "start" | "center" | "end",
  ): Promise<{ start: number; end: number } | null> {
    const held = this.cardLine(line);
    if (!held) return null;
    let start = Math.min(from, to);
    let end = Math.max(from, to);
    if (act !== "caret") {
      if (end <= start) {
        start = held.text.length - held.text.trimStart().length;
        end = start + 1;
      }
      if (!held.text.slice(start, end).trim()) throw new Error(NOTHING_TO_FOLLOW());
    }
    const result = await actOnCardLine(held, {
      act,
      from: start,
      to: end,
      ...(block ? { block } : {}),
    });
    this.refuseCardMark(result);
    return { start, end };
  }

  /** Starts the card's visual mode over several lines of one body; null when the lines are not read-only words of one (`cardTake.ts`). */
  protected async markCardLines(
    start: { line: number; character: number },
    end: { line: number; character: number },
  ): Promise<true | null> {
    const first = this.cardLine(start.line);
    const last = this.cardLine(end.line);
    if (!first || !last) return null;
    for (let at = start.line; at <= end.line; at++) {
      const frame = this.cardLine(at)?.inFrame;
      if (frame && frame.frame === first.inFrame?.frame && frame.writable !== 0) return null;
    }
    const marked = await markCardWords("visual", first, start.character, last, end.character);
    if (marked === null) return null;
    this.refuseCardMark(marked);
    return true;
  }

  /** Throws the refusal a page's answer other than done stands for. */
  protected refuseCardMark(result: CardActResult): void {
    if (result === "moved") throw new Error(MOVED_WORDS());
    if (result === "none") throw new Error(NOTHING_TO_FOLLOW());
    if (result === "locked") throw new Error(READ_ONLY_WORDS());
  }

  /** Whether the text a line named is no longer what the window shows there. */
  protected abstract moved(line: number): boolean;

  isEqual(other: TextEditor): boolean {
    return other.id === this.id;
  }

  async focus(): Promise<void> {
    // The window is always the active editor, and focus is the page's own.
  }

  async revealRange(range: Range): Promise<void> {
    const { line, character } = range.start;
    const to =
      range.end.line === line ? range.end.character : this.document.lineAt(line).text.length;
    await this.revealAt(line, character, to);
  }

  async revealLine(lineNumber: number, at: RevealLineAt): Promise<void> {
    const length = this.document.lineAt(lineNumber).text.length;
    await this.revealRangeAt(new Range(lineNumber, 0, lineNumber, length), at);
  }

  /**
   * Crown, center and bottom (`Scroll.ts`): the characters of `range` on the
   * line VS Code would reveal go to the top, middle or bottom of what each
   * scroller holding them shows. One line here can be a whole paragraph, so
   * the words themselves go there, not the paragraph's first line.
   */
  async revealRangeAt(range: Range, at: RevealLineAt): Promise<void> {
    const block = at === "top" ? "start" : at === "bottom" ? "end" : "center";
    const line =
      at === "top"
        ? range.start.line
        : at === "bottom"
          ? range.end.line
          : Math.floor((range.start.line + range.end.line) / 2);
    const from = line === range.start.line ? range.start.character : 0;
    const to =
      line === range.end.line ? range.end.character : this.document.lineAt(line).text.length;
    await this.revealAt(line, from, to, block);
  }

  /**
   * Scrolls characters `from` to `to` of a line to `block` of every scroller
   * holding them, or with none only as far as brings them into sight. A
   * card's page places them in its own scrollers first; the window then
   * measures where they ended and moves its own, since a page never scrolls
   * the window.
   */
  protected async revealAt(
    line: number,
    from: number,
    to: number,
    block?: "start" | "center" | "end",
  ): Promise<void> {
    const card = this.cardLine(line);
    const span = await this.onCardPage(line, from, to, "scroll", block);
    const at: RevealBlock = block ?? "nearest";
    if (card?.inFrame && span) {
      const measured = await measureCardLine(card, span.start, span.end);
      const rects = measured ? cardRectsInWindow(measured) : [];
      if (rects.length) bringIntoView(card.inFrame.frame, ...extentOf(rects), at);
      return;
    }
    const element = this.elementOf(line, from);
    if (!element) return;
    // A line whose text changed measures nothing (`rectsOf`), so its element stands in.
    const rects =
      to > from
        ? this.rectsOf({
            type: "character",
            start: new Position(line, from),
            end: new Position(line, to),
          })
        : [];
    bringIntoView(
      element,
      ...extentOf(rects.length ? rects : [element.getBoundingClientRect()]),
      at,
    );
  }

  /** Copying joins every target through the IDE's clipboard (`windowIde.ts`), so this editor is never asked to. */
  async clipboardCopy(): Promise<void> {
    throw new Error(NOT_IN_WINDOW(m.hatsWhatCopy()));
  }

  async clipboardPaste(): Promise<void> {
    throw new Error(NOT_IN_WINDOW(m.hatsWhatPaste()));
  }

  /** What the command acts on, from the place its target sits in: the range given, else the one the engine selected, else the window's own selection. */
  hatTarget(range?: Range): HatTarget {
    const at = range ?? targetedOn(this) ?? (this.selections[0] as Range | undefined);
    const line = at?.start.line ?? 0;
    const held = this.cardLine(line);
    const element = held?.inFrame?.frame ?? this.elementOf(line, at?.start.character);
    const text = this.document.lineAt(line).text;
    const single = at && !at.isEmpty && at.isSingleLine;
    const from = at?.start.character ?? 0;
    return hatTarget({
      element: element ?? null,
      line: text,
      selected: single ? text.slice(from, at.end.character) : "",
      at: held?.inFrame
        ? { line: held, from, to: single ? at.end.character : Math.min(from + 1, text.length) }
        : null,
    });
  }

  async openLink(range: Range, options?: { openAside: boolean }): Promise<void> {
    // Follow split shows the task's Browser tab beside the card, which a link opens in.
    if (options?.openAside) return runOnTarget("cards.show-browser", this.hatTarget(range));
    if (
      await this.onCardPage(range.start.line, range.start.character, range.end.character, "follow")
    )
      return;
    if (this.moved(range.start.line)) throw new Error(MOVED_WORDS());
    const element = this.elementOf(range.start.line, range.start.character);
    const outcome = element ? pressControlAround(element) : "none";
    if (outcome === "none") throw new Error(NOTHING_TO_FOLLOW());
    if (outcome === "unavailable") throw new Error(NOT_AVAILABLE());
  }

  /**
   * Selects a range across lines of one card's page, as the page's own selection,
   * which Annotate then takes: outside one block of code, the engine's one
   * selection cannot be set across a card's lines (`CARD_PAGE_WORDS`).
   */
  private async takeAcrossCardLines(range: Range, first: HatLine, last: HatLine): Promise<void> {
    const start = Math.min(range.start.character, Math.max(0, first.text.length - 1));
    const result = await actOnCardLine(first, {
      act: "take",
      from: start,
      to: first.text.length,
      end: { line: last, to: range.end.character > 0 ? range.end.character : last.text.length },
    });
    if (result === "moved") throw new Error(MOVED_WORDS());
    if (result !== "done") throw new Error(m.hatsAnswerAnnotateUnreachable());
  }

  /** Cursorless's comment is Annotate on the target (docs/talon-door.md, "Comment is Annotate"). */
  async toggleLineComment(ranges?: Range[]): Promise<void> {
    if (ranges && ranges.length > 1) throw new Error(ONE_SELECTION_WORDS());
    const range = ranges?.[0];
    const held = range ? this.cardLine(range.start.line) : undefined;
    let frame: HTMLIFrameElement | null = held?.inFrame?.frame ?? null;
    if (range && held && range.start.line !== range.end.line) {
      const last = this.cardLine(range.end.line);
      if (!last || last.inFrame?.frame !== frame)
        throw new Error(m.hatsAnswerAnnotateUnreachable());
      await this.takeAcrossCardLines(range, held, last);
    } else if (range && held && !range.isEmpty)
      await this.onCardPage(range.start.line, range.start.character, range.end.character, "take");
    else if (
      !held &&
      (range?.isEmpty ?? true) &&
      document.activeElement instanceof HTMLIFrameElement
    )
      frame = document.activeElement;
    noteBoxOpened(await annotateFrame(frame));
  }

  async fold(ranges?: Range[]): Promise<void> {
    await foldAtTarget(false, this.hatTarget(ranges?.[0]));
  }

  async unfold(ranges?: Range[]): Promise<void> {
    await foldAtTarget(true, this.hatTarget(ranges?.[0]));
  }

  async showReferences(range?: Range): Promise<void> {
    const words = range ?? targetedOn(this) ?? (this.selections[0] as Range | undefined);
    await referenceAtTarget(
      this.hatTarget(range),
      words && !words.isEmpty ? () => this.toggleLineComment([words]) : undefined,
    );
  }

  async revealDefinition(range?: Range): Promise<void> {
    await runOnTarget("cards.show-info", this.hatTarget(range));
  }

  async revealTypeDefinition(range?: Range): Promise<void> {
    const projectId = await projectOfTarget(this.hatTarget(range));
    if (!projectId) throw new Error(m.hatsAnswerNoTask());
    projectFocus.pick(projectId);
  }

  async showDebugHover(range?: Range): Promise<void> {
    await runOnTarget("cards.show-crewmate", this.hatTarget(range));
  }

  async quickFix(range?: Range): Promise<void> {
    await runOnTarget("focus.card-actions", this.hatTarget(range));
  }

  async showHover(range?: Range): Promise<void> {
    hoverAtTarget(this.hatTarget(range));
  }

  editNewNotebookCellAbove = this.unsupported(() => m.hatsWhatNotebook());
  editNewNotebookCellBelow = this.unsupported(() => m.hatsWhatNotebook());
  toggleBreakpoint = this.refuses("toggleLineBreakpoint");
  indentLine = this.refuses("indentLine");
  outdentLine = this.refuses("outdentLine");
  insertLineAfter = this.unsupported(() => m.hatsWhatInsertLine());
  rename = this.refuses("rename");
  extractVariable = this.refuses("extractVariable");
  gitAccept = this.refuses("gitAccept");
  gitRevert = this.refuses("gitRevert");
  gitStageFile = this.refuses("gitStage");
  gitUnstageFile = this.refuses("gitUnstage");
  gitStageRange = this.refuses("gitStage");
  gitUnstageRange = this.refuses("gitUnstage");

  /** The words of a refusal are the support table's in the person's own Talon word, which the door reads first (`fork_ownRefusal.ts`). */
  private refuses(action: string): () => Promise<void> {
    return async () => {
      throw new Error((await ownRefusalOf(action)) ?? NOT_IN_WINDOW(action));
    };
  }

  private unsupported(what: () => string): () => Promise<void> {
    return () => Promise.reject(new Error(NOT_IN_WINDOW(what())));
  }
}

/**
 * The window's read-only text, which no text box holds, as the text editors
 * Cursorless's engine runs commands on (docs/talon-door.md): the window's own
 * prose, each card's or panel's page, and each block of code as one of its own. Selecting,
 * scrolling and copying work on the window's own text a hat names, and copying
 * works on a card page's words too, which its own page selects, scrolls to,
 * follows and, in a text box, edits; every other edit refuses in words, since
 * only a text box can be edited (`BoxEditor`).
 */
export class WindowEditor extends WindowEditorBase {
  readonly document: WindowDocument;
  readonly visibleRanges: Range[];

  constructor(
    readonly lines: readonly HatLine[],
    /** The number each line keeps while the view changes, which its hats are known by (`slotFor` in `hatAllocator.ts`). */
    readonly slots: readonly number[],
    /** The line a command's cursor sits on when nothing is selected: the one nearest the focused control. */
    private readonly nearest: number,
    readonly id = "window",
    languageId = "plaintext",
    /**
     * The window's own read-only lines in reading order, its blocks of code
     * included, among which a take of a range over several of this editor's
     * lines selects: another editor's lines can lie between its two ends.
     */
    private readonly around: readonly HatLine[] = lines,
    /** Where hats are ranked from: the cursor's place, in a card's page too, or the start of `nearest`. */
    private readonly rankFrom: Position = new Position(nearest, 0),
  ) {
    super();
    this.document = new WindowDocument(lines, languageId, id);
    this.visibleRanges = lines.map(
      (line, index) =>
        new Range(
          new Position(index, line.shown?.from ?? 0),
          new Position(index, line.shown?.to ?? 0),
        ),
    );
  }

  private live = false;

  /** Shows the words that name empty boxes as text while hats are allocated, and hides them again for a command. */
  expose(on: boolean): void {
    this.document.exposed = on;
  }

  /** Whether a line names an empty text box of a card's page, which has no words of its own. */
  isEmptyLine(index: number): boolean {
    return this.lines[index]?.empty !== undefined;
  }

  /**
   * Hats are ranked from where the cursor is (`rankFrom`); once they are
   * placed, a command reads the window's own selection (`selections`).
   */
  goLive(): void {
    this.live = true;
  }

  /** The page's own selection, read each time, as VS Code's editor reads its own. */
  get selections(): Selection[] {
    if (!this.live) return [new Selection(this.rankFrom, this.rankFrom)];
    return [this.windowSelection() ?? new Selection(this.nearest, 0, this.nearest, 0)];
  }

  /** Whether the window's own selection lies on one of this editor's lines, which makes it the editor "this" names. */
  holdsSelection(): boolean {
    return this.windowSelection() !== null;
  }

  private windowSelection(): Selection | null {
    if (!this.live) return null;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    const found = this.lines.findIndex(
      (line) => offsetIn(line, range.startContainer, range.startOffset) !== null,
    );
    const line = this.lines[found];
    const start = line ? offsetIn(line, range.startContainer, range.startOffset) : null;
    const end = line ? offsetIn(line, range.endContainer, range.endOffset) : null;
    return start !== null && end !== null ? new Selection(found, start, found, end) : null;
  }

  async setSelections(selections: Selection[], opts?: SetSelectionsOpts): Promise<void> {
    if (selections.length > 1) throw new Error(ONE_SELECTION_WORDS());
    const [first] = selections;
    const frame = this.lines.every((line) => line.inFrame?.frame === this.lines[0]?.inFrame?.frame)
      ? (this.lines[0]?.inFrame?.frame ?? null)
      : null;
    if (!first || cursorStaysInOpenedBox(opts) || restoreElsewhere(opts, frame)) return;
    targeted = { editor: this, range: first };
    const { start, end } = first;
    if (!this.lines[start.line] || !this.lines[end.line]) return;
    let reachable = false;
    for (let at = start.line; at <= end.line; at++) if (!this.lines[at]?.inFrame) reachable = true;
    const whole = this.wholeFile(first);
    if (!reachable) {
      // A take, pre or post (SetSelection passes highlightWord) goes to the card's own cursor (`cardTake.ts`).
      const setting = opts?.focusEditor === true && opts.highlightWord !== undefined;
      if (start.line !== end.line) {
        // A range that ends at the start of a line ends at the end of the line before it, as takeCodeLines reads one.
        const back = end.character === 0 && end.line > start.line;
        const last = back
          ? { line: end.line - 1, character: this.lines[end.line - 1]?.text.length ?? 0 }
          : end;
        const marked =
          setting && last.line > start.line && last.character > 0
            ? await this.markCardLines(start, last)
            : null;
        // One block of code in a card's page is a file, and its scopes run over its lines.
        if (marked === null) await this.takeCodeLines(start, end);
        return;
      }
      const framed = this.cardLine(start.line)?.inFrame;
      // A change removed words of the card's box and now puts the cursor where they were: the page gives its box focus and caret back.
      if (framed && cardsEdited.has(framed.frame)) {
        if (opts?.focusEditor === true) giveFocusBack(framed.frame);
        return;
      }
      if (end.character <= start.character) {
        // A cursor with nothing selected goes into a text box of the card, and has no place in its read-only words.
        // An empty box's hat names the box itself, so it takes the cursor whatever the box allows.
        if (framed?.writable || this.cardLine(start.line)?.empty)
          await this.onCardPage(start.line, start.character, start.character, "caret");
        else if (opts?.focusEditor === true) {
          const held = this.cardLine(start.line);
          const at = held ? cursorCharacter(held, start.character) : null;
          const marked =
            held && at !== null && setting
              ? await markCardWords("cursor", held, at, held, at + 1)
              : null;
          if (marked === null) throw new Error(NO_CARET_WORDS());
          this.refuseCardMark(marked);
        }
        return;
      }
      if (setting) {
        const held = this.cardLine(start.line);
        const marked = held
          ? await markCardWords("visual", held, start.character, held, end.character)
          : null;
        if (marked !== null) {
          this.refuseCardMark(marked);
          return;
        }
      }
      await this.onCardPage(start.line, start.character, end.character, "take");
      return;
    }
    const ends = [start.line, end.line].filter((at) => !this.lines[at]?.inFrame);
    if (ends.some((at) => this.moved(at))) throw new Error(MOVED_WORDS());
    const span = this.takenSpan(start, end, whole);
    if (!span) return;
    const range = document.createRange();
    range.setStart(span.from.node, span.from.offset);
    range.setEnd(span.to.node, span.to.offset);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  /**
   * The two places the page's one selection runs between for a take of the
   * window's own lines from `start` to `end`, the one owner of what such a
   * take selects; null when none of those lines holds a place.
   */
  private takenSpan(
    start: Position,
    end: Position,
    whole: boolean,
  ): { from: Point; to: Point } | null {
    // The lines run in reading order and the page's one selection in the order of its nodes,
    // so it runs from the earliest place one of the lines starts to the latest place one ends.
    let from: Point | null = null;
    let to: Point | null = null;
    // Lines run down the window, so another column's lines can lie between the two ends: only those in the
    // smallest element that holds both ends count, unless the range is the whole file.
    const holder = whole ? undefined : this.holderOf(start, end);
    for (let at = start.line; at <= end.line; at++) {
      const line = this.lines[at];
      // A line between the two ends whose text changed holds no place to start or end at.
      if (!line || line.inFrame || this.moved(at)) continue;
      const between = at > start.line && at < end.line;
      if (between && holder && !holder.contains(this.elementOf(at) ?? null)) continue;
      const wanted = at === start.line ? start.character : 0;
      const last = at === end.line ? end.character : line.text.length;
      const head =
        pointIn(line, wanted, "start") ?? pointIn(line, wanted, "end") ?? edgeIn(line, "start");
      const tail =
        pointIn(line, last, "end") ?? pointIn(line, last, "start") ?? edgeIn(line, "end");
      if (!head || !tail) continue;
      if (!from || before(head, from)) from = head;
      if (!to || before(to, tail)) to = tail;
    }
    return from && to ? { from, to } : null;
  }

  /**
   * The words a take of a range over several of the window's own lines
   * selects, line by line: a block of code between its ends is another
   * editor's lines and still among them, and another column's lines drawn
   * between them are not. Null for a range on one line, or with an end in a
   * card's page or on a line whose text changed: the document's own lines
   * between its ends stand for those.
   */
  private takenWords(range: GeneralizedRange): TakenPart[] | null {
    const start = range.type === "line" ? new Position(range.start, 0) : range.start;
    const end =
      range.type === "line"
        ? new Position(range.end, this.lines[range.end]?.text.length ?? 0)
        : range.end;
    if (start.line >= end.line) return null;
    const head = this.lines[start.line];
    const tail = this.lines[end.line];
    if (!head || !tail || head.inFrame || tail.inFrame) return null;
    if (this.moved(start.line) || this.moved(end.line)) return null;
    const span = this.takenSpan(start, end, this.wholeFile(new Range(start, end)));
    return span ? takenParts(this.around, span.from, span.to) : null;
  }

  takenText(range: Range): string | undefined {
    return this.takenWords({ type: "character", start: range.start, end: range.end })
      ?.map(({ line, spans }) => spans.map(([from, to]) => line.text.slice(from, to)).join(""))
      .join("\n");
  }

  /**
   * Each range's words as its first measure took them. A held highlight is
   * measured again on every scan and scroll, and once an end line changes a
   * new take of it could no longer be read, so its lines would fall back to
   * the document's, another column's included.
   */
  private readonly measured = new WeakMap<GeneralizedRange, TakenPart[] | null>();

  private measuredWords(range: GeneralizedRange): TakenPart[] | null {
    if (!this.measured.has(range)) this.measured.set(range, this.takenWords(range));
    return this.measured.get(range) ?? null;
  }

  /** Whether a range holds the whole file's words, whatever lines are its first and last. */
  private wholeFile(range: Range): boolean {
    return this.document.getText(range).trim() === this.document.getText().trim();
  }

  /** The smallest element that holds both ends of a range; none when an end is in a card's page. */
  private holderOf(start: Position, end: Position): Element | undefined {
    const tail = this.elementOf(end.line, Math.max(end.character - 1, 0));
    let holder = tail && this.elementOf(start.line, start.character);
    while (holder && tail && !holder.contains(tail)) holder = holder.parentElement ?? undefined;
    return holder;
  }

  /** Takes the words of a block of code in a card's page that run over several of its lines, which the page selects as one. */
  private async takeCodeLines(start: Position, end: Position): Promise<void> {
    const first = this.cardLine(start.line);
    // A range that ends at the start of a line ends at the end of the line before it.
    const last =
      end.character === 0 && end.line > start.line
        ? { line: end.line - 1, to: this.lines[end.line - 1]?.text.length ?? 0 }
        : { line: end.line, to: end.character };
    const tail = this.cardLine(last.line);
    const same =
      first?.code &&
      tail?.code?.block === first.code.block &&
      tail.inFrame?.frame === first.inFrame?.frame;
    if (!first || !tail || !same || last.line === start.line || last.to < 1)
      throw new Error(CARD_PAGE_WORDS());
    const result = await actOnCardLine(first, {
      act: "take",
      from: start.character,
      to: first.text.length,
      end: { line: tail, to: last.to },
    });
    if (result === "moved") throw new Error(MOVED_WORDS());
    if (result === "locked") throw new Error(READ_ONLY_WORDS());
  }

  async edit(edits: Edit[]): Promise<boolean> {
    // A bring asks every editor of its targets to apply the edits it filtered to it, which may be none.
    if (edits.length === 0) return true;
    const writable = edits.every(
      (edit) =>
        edit.range.start.line === edit.range.end.line &&
        this.cardLine(edit.range.start.line)?.inFrame?.writable === 1,
    );
    if (!writable) throw new Error(READ_ONLY_WORDS());
    // Before any text changes: one cursor per target cannot be left afterwards.
    if (oneCursorCommand && edits.length > 1) throw new Error(ONE_SELECTION_WORDS());
    // Last edit first, so each earlier range still means what the page read: it checks every word against its own read.
    const ordered = [...edits].sort(
      (a, b) =>
        b.range.start.line - a.range.start.line ||
        b.range.start.character - a.range.start.character,
    );
    let frame: HTMLIFrameElement | undefined;
    for (const { range, text } of ordered) {
      const card = this.cardLine(range.start.line);
      if (!card || (range.isEmpty && !text)) continue;
      frame = card.inFrame?.frame;
      if (frame) cardsEdited.add(frame);
      const result = await actOnCardLine(card, {
        act: "edit",
        from: range.start.character,
        to: range.end.character,
        text,
      });
      if (result === "moved") throw new Error(MOVED_WORDS());
      if (result !== "done") throw new Error(READ_ONLY_WORDS());
    }
    // The act put the window's focus in the card; the cursor goes back to where the command began, as a message box's edit does.
    if (commandStart !== frame) returnCursorToStart();
    return true;
  }

  async insertSnippet(): Promise<void> {
    throw new Error(READ_ONLY_WORDS());
  }

  protected elementOf(line: number, character = 0): Element | undefined {
    const held = this.lines[line];
    return (held && (elementAt(held, character) ?? elementAt(held, 0))) ?? undefined;
  }

  /** The pieces of a line and the element each sits in, which the page's own scopes read (`windowScopes.ts`); none for a card's page line. */
  linePieces(line: number): { at: number; length: number; element: Element }[] {
    return (this.lines[line]?.segments ?? []).map((piece) => ({
      at: piece.at,
      length: piece.to - piece.from,
      element: piece.element,
    }));
  }

  protected override cardLine(line: number): HatLine | undefined {
    const held = this.lines[line];
    return held?.inFrame ? held : undefined;
  }

  /** A button or word React relabelled in place no longer says what the hat named. */
  protected moved(line: number): boolean {
    const held = this.lines[line];
    return !held || (!held.inFrame && lineMoved(held));
  }

  rectsOf(range: GeneralizedRange): DOMRect[] {
    // A line whose text changed since the range named it draws nothing; the other lines still do.
    const taken = this.measuredWords(range);
    if (taken)
      return taken.flatMap(({ line, spans }) =>
        lineMoved(line) ? [] : spans.flatMap(([from, to]) => lineRects(line, from, to)),
      );
    const first = range.type === "line" ? range.start : range.start.line;
    const last = range.type === "line" ? range.end : range.end.line;
    const out: DOMRect[] = [];
    for (let at = first; at <= last; at++) {
      const line = this.lines[at];
      if (!line || this.moved(at)) continue;
      const from = range.type === "character" && at === first ? range.start.character : 0;
      const to = range.type === "character" && at === last ? range.end.character : line.text.length;
      out.push(...lineRects(line, from, to));
    }
    return out;
  }

  /** Where the words of a range that sit in a card are drawn, as each card's page measured them. */
  async cardBoxesOf(range: GeneralizedRange): Promise<CardBoxes[]> {
    // A take of the window's own lines selects none of a card's words drawn between its two ends.
    if (this.measuredWords(range)) return [];
    const first = range.type === "line" ? range.start : range.start.line;
    const last = range.type === "line" ? range.end : range.end.line;
    const out: CardBoxes[] = [];
    for (let at = first; at <= last; at++) {
      const card = this.cardLine(at);
      if (!card) continue;
      const from = range.type === "character" && at === first ? range.start.character : 0;
      const to = range.type === "character" && at === last ? range.end.character : card.text.length;
      const held = await measureCardLine(card, from, to);
      if (held) out.push(held);
    }
    return out;
  }
}

let boxIds = 0;
const idOfBox = new WeakMap<Field, string>();

/**
 * One text box of the window as a text editor over its whole value: a message
 * box takes edits, any other box reads only. The document is the box's text as
 * it was when the editor was made; an edit finds the box changed since and
 * refuses in words.
 */
export class BoxEditor extends WindowEditorBase {
  readonly id: string;
  document: InMemoryTextDocument;
  visibleRanges: Range[] = [];
  private scan: readonly HatLine[] = [];
  private rankFrom = new Position(0, 0);
  private live = false;
  /** The box's document with no words in it, and the one that holds its hint while hats are allocated. */
  private bare: InMemoryTextDocument;
  private named: InMemoryTextDocument | null = null;

  constructor(
    readonly field: Field,
    private readonly changed: (event: TextDocumentChangeEvent) => void,
  ) {
    super();
    let id = idOfBox.get(field);
    if (id === undefined) {
      id = `box-${boxIds++}`;
      idOfBox.set(field, id);
    }
    this.id = id;
    // A secret box's value is never read: it is an empty spot to put a cursor in.
    this.bare = new InMemoryTextDocument(
      URI.parse(`infinitary://${id}`),
      "plaintext",
      isSecretBox(field) ? "" : field.value,
    );
    this.document = this.bare;
  }

  /** The line that names this box while it is empty: its hint, name or tag. */
  get emptyLine(): HatLine | undefined {
    return this.scan.find((line) => line.empty !== undefined);
  }

  /** Shows the words that name the box as its text while hats are allocated, and hides them again for a command. */
  expose(on: boolean): void {
    this.document = on && this.named ? this.named : this.bare;
  }

  /** Whether the box still holds the text this editor's document has. */
  get current(): boolean {
    if (!this.field.isConnected) return false;
    return isSecretBox(this.field) || this.field.value === this.bare.text;
  }

  /**
   * The lines of the box that show, and where its hats are ranked from: its
   * caret while it holds focus, otherwise the start of the line nearest the
   * focused control.
   */
  place(scan: readonly HatLine[], nearestBase: number | null, caret: number | null = null): void {
    this.scan = scan;
    this.live = false;
    const naming = scan.find((line) => line.empty !== undefined);
    this.named = naming
      ? new InMemoryTextDocument(URI.parse(`infinitary://${this.id}`), "plaintext", naming.text)
      : null;
    this.document = this.bare;
    this.rankFrom =
      caret !== null
        ? this.bare.positionAt(caret)
        : new Position(nearestBase === null ? 0 : this.bare.positionAt(nearestBase).line, 0);
    this.visibleRanges = scan.length
      ? scan.map((line) => {
          const at = this.bare.positionAt(line.ownerBase).line;
          return new Range(at, line.shown?.from ?? 0, at, line.shown?.to ?? 0);
        })
      : [this.bare.range];
  }

  goLive(): void {
    this.live = true;
  }

  /** The scanned line that starts at this line of the document, which a hat's place is measured in. */
  hatLine(line: number): HatLine | undefined {
    const base = this.document.offsetAt(new Position(line, 0));
    return this.scan.find((candidate) => candidate.ownerBase === base);
  }

  get selections(): Selection[] {
    if (!this.live) return [new Selection(this.rankFrom, this.rankFrom)];
    const start = this.document.positionAt(this.field.selectionStart ?? 0);
    const end = this.document.positionAt(this.field.selectionEnd ?? 0);
    return [
      this.field.selectionDirection === "backward"
        ? new Selection(end, start)
        : new Selection(start, end),
    ];
  }

  async setSelections(selections: Selection[], opts?: SetSelectionsOpts): Promise<void> {
    if (selections.length > 1) throw new Error(ONE_SELECTION_WORDS());
    const [first] = selections;
    if (!first || cursorStaysInOpenedBox(opts) || restoreElsewhere(opts, this.field)) return;
    targeted = { editor: this, range: first };
    if (!this.field.isConnected) throw new Error(MOVED_WORDS());
    // Offsets of an older text name other characters than the hat did.
    if (opts?.focusEditor === true && !this.current) throw new Error(MOVED_WORDS());
    // A restore puts the cursor back in the box it was in, as Cursorless does in VS Code.
    if (opts?.focusEditor === true || this.field === commandStart) this.field.focus();
    const start = this.document.offsetAt(first.start);
    const end = this.document.offsetAt(first.end);
    selectIn(this.field, start, end, first.isReversed ? "backward" : "forward");
  }

  /**
   * `follow` on an empty box's hat puts the cursor in the box, as take does; on a word it presses the
   * control around the box if there is one, and otherwise puts the cursor at the word, as a click does.
   */
  override async openLink(range: Range, options?: { openAside: boolean }): Promise<void> {
    if (options?.openAside) return super.openLink(range, options);
    if (this.emptyLine) {
      this.field.focus();
      selectIn(this.field, 0, 0);
      return;
    }
    if (!controlAround(this.field)) {
      if (this.moved(range.start.line)) throw new Error(MOVED_WORDS());
      const at = this.document.offsetAt(range.start);
      this.field.focus();
      selectIn(this.field, at, at);
      return;
    }
    return super.openLink(range, options);
  }

  /**
   * Edits go through the message box's own edit, so undo and the draft see
   * them as typing; the engine hears each change, so its selections and hats
   * follow the text.
   */
  async edit(all: Edit[]): Promise<boolean> {
    // An edit of nothing into nothing, such as a bring of an empty box's hat, would still
    // run the box's delete, which takes the character before the caret.
    const edits = all.filter((edit) => !(edit.range.isEmpty && edit.text === ""));
    if (edits.length === 0) return true;
    const rule = boxWriteRule(this.field);
    if (rule === "secret") throw new Error(SECRET_BOX_WORDS());
    if (rule === "two-steps") throw new Error(BOX_TWO_STEPS_WORDS());
    if (!this.current) throw new Error(MOVED_WORDS());
    // Before any text changes: one cursor per target cannot be left afterwards.
    if (oneCursorCommand && edits.length > 1) throw new Error(ONE_SELECTION_WORDS());
    const box = this.field;
    // The message box's edit focuses the box it writes in; the cursor goes back to where it was.
    const returnTo = commandStart ?? document.activeElement;
    const spans = edits
      .map((edit) => ({
        start: this.document.offsetAt(edit.range.start),
        end: this.document.offsetAt(edit.range.end),
        text: edit.text,
      }))
      // Last edit first, so each earlier range still means what it said.
      .sort((a, b) => b.start - a.start || b.end - a.end);
    editLog.push({
      box: this.id,
      spans: spans.map(({ start, end, text }) => ({ start, end, length: text.length })),
    });
    for (const span of spans) {
      selectIn(box, span.start, span.end);
      if (!editAnyBox(box, span.text)) throw new Error(READ_ONLY_WORDS());
    }
    const changes = this.document.edit(edits);
    this.changed({ document: this.document, contentChanges: changes });
    if (
      returnTo instanceof HTMLElement &&
      returnTo !== box &&
      returnTo.isConnected &&
      openedBox === null
    )
      returnTo.focus();
    return true;
  }

  /**
   * Each range is replaced by the snippet's text: its selected-text variable
   * holds the words the range had, each placeholder shows its default, and the
   * cursor goes to the first placeholder of the first range.
   */
  async insertSnippet(snippet: string, ranges?: Range[]): Promise<void> {
    const where = [...(ranges ?? this.selections.map((selection) => selection as Range))].sort(
      (a, b) => this.document.offsetAt(a.start) - this.document.offsetAt(b.start),
    );
    const filled = where.map((range) => {
      const parsed = new SnippetParser().parse(snippet);
      const selected = this.document.getText(range);
      parsed.resolveVariables({
        resolve: (variable) => (variable.name === "TM_SELECTED_TEXT" ? selected : undefined),
      });
      const [first] = [...parsed.placeholders].sort(Placeholder.compareByIndex);
      return {
        range,
        text: parsed.toString(),
        cursor: first ? { at: parsed.offset(first), length: parsed.fullLen(first) } : null,
      };
    });
    await this.edit(filled.map(({ range, text }) => ({ range, text })));
    const [head] = filled;
    if (!head) return;
    const base = this.document.offsetAt(head.range.start);
    const at = base + (head.cursor?.at ?? head.text.length);
    this.field.focus();
    selectIn(this.field, at, at + (head.cursor?.length ?? 0));
  }

  protected elementOf(): Element | undefined {
    return this.field;
  }

  /** A text box scrolls its own words; the window brings the box itself into sight. */
  protected override async revealAt(
    _line: number,
    _from: number,
    _to: number,
    block?: "start" | "center" | "end",
  ): Promise<void> {
    this.field.scrollIntoView({ block: block ?? "nearest", behavior: "instant" });
  }

  protected moved(): boolean {
    return !this.current;
  }

  /** A box that holds text and shows none of it, because a card covers it or it is scrolled away. */
  get hidden(): boolean {
    return this.scan.length === 0 && this.bare.text !== "";
  }

  rectsOf(range: GeneralizedRange): DOMRect[] {
    if (!this.current || isSecretBox(this.field)) return [];
    const mirror = mirrorOf(this.field);
    document.body.append(mirror);
    try {
      const node = mirror.firstChild;
      if (!(node instanceof Text)) return [];
      const first = range.type === "line" ? range.start : range.start.line;
      const last = range.type === "line" ? range.end : range.end.line;
      const from =
        range.type === "line"
          ? this.document.offsetAt(new Position(first, 0))
          : this.document.offsetAt(range.start);
      const to =
        range.type === "line"
          ? this.document.offsetAt(new Position(last, this.document.lineAt(last).text.length))
          : this.document.offsetAt(range.end);
      // The words a box has scrolled out of sight lie outside it, over other text.
      const sight = fieldSight(this.field);
      return rectsIn(node, from, to).flatMap((rect) => {
        const left = Math.max(rect.left, sight.left);
        const top = Math.max(rect.top, sight.top);
        const width = Math.min(rect.right, sight.right) - left;
        const height = Math.min(rect.bottom, sight.bottom) - top;
        return width > 0 && height > 0 ? [new DOMRect(left, top, width, height)] : [];
      });
    } finally {
      mirror.remove();
    }
  }
}
