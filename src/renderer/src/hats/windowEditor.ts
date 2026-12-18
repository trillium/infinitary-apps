import { URI } from "vscode-uri";
import { copyText } from "../clipboard";
import { editMessageBox } from "../design/core/ComposerField";
import {
  type Edit,
  type EditableTextEditor,
  Position,
  Range,
  type RevealLineAt,
  Selection,
  type SetSelectionsOpts,
  type TextDocument,
  type TextEditor,
  type TextLine,
} from "../cursorless/lib-common/index";
import { InMemoryTextLine } from "../cursorless/lib-common/ide/inMemoryTextEditor/InMemoryTextLine";
import type { HatLine } from "./hatTargets";

/** Why Cursorless cannot do an action on the window's text, in words Talon prints. */
// i18n-exempt: the answer of a Talon command, read where Talon prints it
export const NOT_IN_WINDOW = (what: string) => `${what} has no meaning on Infinitary's window`;
// i18n-exempt: the answer of a Talon command, read where Talon prints it
export const NOTHING_TO_FOLLOW = "There is no link or button there to follow";
// i18n-exempt: the answer of a Talon command, read where Talon prints it
export const READ_ONLY_WORDS = "That text is read-only; only the message boxes can be edited";
// i18n-exempt: the answer of a Talon command, read where Talon prints it
export const MOVED_WORDS = "That text moved before the edit ran; say the command again";

/** Each line's offsets start at a slot of its own, so a hat stays on its word as the view changes (`hatAllocator.ts`). */
export const SLOT_SPAN = 2 ** 24;

type Field = HTMLTextAreaElement | HTMLInputElement;

/** The window's lines as one document, with offsets that belong to each line's own slot. */
export class WindowDocument implements TextDocument {
  readonly uri = URI.parse("infinitary://window");
  readonly filename = "window";
  readonly languageId = "plaintext";
  readonly version = 0;
  readonly eol = "LF" as const;

  constructor(
    private readonly lines: readonly HatLine[],
    private readonly starts: readonly number[],
  ) {}

  get lineCount(): number {
    return this.lines.length;
  }

  get range(): Range {
    const last = Math.max(this.lines.length - 1, 0);
    return new Range(0, 0, last, this.lines[last]?.text.length ?? 0);
  }

  lineAt(lineOrPosition: number | Position): TextLine {
    const index = typeof lineOrPosition === "number" ? lineOrPosition : lineOrPosition.line;
    const clamped = Math.min(Math.max(index, 0), Math.max(this.lines.length - 1, 0));
    const last = clamped === this.lines.length - 1;
    return new InMemoryTextLine(
      clamped,
      this.starts[clamped] ?? 0,
      this.lines[clamped]?.text ?? "",
      last ? undefined : "\n",
    );
  }

  offsetAt(position: Position): number {
    return (this.starts[position.line] ?? 0) + position.character;
  }

  positionAt(offset: number): Position {
    const found = this.starts.indexOf(Math.floor(offset / SLOT_SPAN) * SLOT_SPAN);
    const line = found < 0 ? Math.max(this.lines.length - 1, 0) : found;
    return new Position(line, offset - (this.starts[line] ?? 0));
  }

  getText(range?: Range): string {
    if (!range) return this.lines.map((line) => line.text).join("\n");
    const out: string[] = [];
    for (let at = range.start.line; at <= range.end.line; at++) {
      const text = this.lines[at]?.text ?? "";
      out.push(
        text.slice(
          at === range.start.line ? range.start.character : 0,
          at === range.end.line ? range.end.character : text.length,
        ),
      );
    }
    return out.join("\n");
  }
}

/** The element that held focus when the running command began, set by the door (`runCommandServerRequest`). */
let commandStart: Element | null = null;

export function beginCommand(): void {
  commandStart = document.activeElement;
}

export function endCommand(): void {
  commandStart = null;
}

/**
 * A command that opened a box and moved focus into it, such as one that opens
 * a card's note box, keeps the cursor there. Cursorless puts the old
 * selection back after a command it ran for a hat's text, which would move
 * the cursor back to the card; so a selection that is only a restore, one set
 * without asking for focus, is left alone once focus is in a text box other
 * than the one the command started in.
 */
function cursorMovedIntoBox(): boolean {
  const now = document.activeElement;
  return (
    commandStart !== null &&
    now !== commandStart &&
    (now instanceof HTMLTextAreaElement || now instanceof HTMLInputElement)
  );
}

function isMessageBox(field: Field | null): field is HTMLTextAreaElement {
  return field instanceof HTMLTextAreaElement && field.hasAttribute("data-composer-field");
}

/**
 * The window's text as the one text editor Cursorless's engine runs commands
 * on (docs/talon-door.md). Selecting, scrolling and copying work on any text a
 * hat names; edits work only in a message box, and refuse in words anywhere
 * else.
 */
export class WindowEditor implements EditableTextEditor {
  readonly id = "window";
  readonly isActive = true;
  readonly options = { insertSpaces: true, tabSize: 4 };
  readonly document: WindowDocument;
  readonly visibleRanges: Range[];

  constructor(
    private readonly lines: readonly HatLine[],
    starts: readonly number[],
    /** The line a cursor sits on when nothing is selected: the one nearest the focused control. */
    private readonly nearest: number,
  ) {
    this.document = new WindowDocument(lines, starts);
    this.visibleRanges = lines.map(
      (line, index) =>
        new Range(
          new Position(index, line.shown?.from ?? 0),
          new Position(index, line.shown?.to ?? 0),
        ),
    );
  }

  isEqual(other: TextEditor): boolean {
    return other.id === this.id;
  }

  private live = false;

  /**
   * Hats are ranked from a cursor on the line nearest the focused control, so
   * they do not move as a selection does; once they are placed, a command
   * reads the window's own selection (`selections`).
   */
  goLive(): void {
    this.live = true;
  }

  /** The window's own selection, read from the page each time, as VS Code's editor reads its own. */
  get selections(): Selection[] {
    if (!this.live) return [new Selection(this.nearest, 0, this.nearest, 0)];
    const focused = document.activeElement;
    if (focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement) {
      const at = this.lines.findIndex((line) => line.field === focused);
      if (at >= 0) return [this.selectionIn(focused, at)];
    }
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      const found = this.lines.findIndex(
        (line) => !line.field && line.node === range.startContainer,
      );
      const line = this.lines[found];
      if (line && range.endContainer === range.startContainer)
        return [
          new Selection(
            found,
            Math.max(range.startOffset - line.base, 0),
            found,
            Math.max(range.endOffset - line.base, 0),
          ),
        ];
    }
    return [new Selection(this.nearest, 0, this.nearest, 0)];
  }

  private selectionIn(field: Field, index: number): Selection {
    const line = this.lines[index];
    const base = line?.base ?? 0;
    const start = (field.selectionStart ?? 0) - base;
    const end = (field.selectionEnd ?? 0) - base;
    return new Selection(index, Math.max(start, 0), index, Math.max(end, 0));
  }

  async setSelections(selections: Selection[], opts?: SetSelectionsOpts): Promise<void> {
    const [first] = selections;
    if (!first) return;
    const restoring = opts?.focusEditor !== true;
    if (restoring && cursorMovedIntoBox()) return;
    const from = this.lines[first.start.line];
    const to = this.lines[first.end.line];
    if (!from || !to) return;
    // A selection that spans lines holds only when they are one text node or one box.
    const owner = (line: HatLine) => line.field ?? line.node;
    const end = owner(from) === owner(to) ? to : from;
    const startOffset = from.base + first.start.character;
    const endOffset = (end === to ? to.base + first.end.character : from.base + from.text.length);
    if (from.field) {
      // A restore puts the cursor back in the box it was in, as Cursorless does in VS Code.
      if (!restoring || from.field === commandStart) from.field.focus();
      from.field.setSelectionRange(startOffset, endOffset);
      return;
    }
    if (!from.node.isConnected) return;
    const range = document.createRange();
    range.setStart(from.node, startOffset);
    range.setEnd(from.node, endOffset);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  /**
   * Edits in one message box go through the box's own edit, so undo and the
   * draft see them as typing. Anything else, or text that moved, refuses.
   */
  async edit(edits: Edit[]): Promise<boolean> {
    const boxes = new Set<Field | null>(
      edits.map((edit) => this.lines[edit.range.start.line]?.field ?? null),
    );
    const [box] = boxes;
    if (boxes.size !== 1 || !box || !isMessageBox(box)) throw new Error(READ_ONLY_WORDS);
    // Last edit first, so each earlier range still means what it said.
    const ordered = [...edits].sort(
      (a, b) =>
        b.range.start.line - a.range.start.line ||
        b.range.start.character - a.range.start.character,
    );
    for (const edit of ordered) {
      const from = this.lines[edit.range.start.line];
      const to = this.lines[edit.range.end.line];
      if (!from || !to) throw new Error(MOVED_WORDS);
      const start = from.base + edit.range.start.character;
      const end = to.base + edit.range.end.character;
      if (box.value.slice(start, end) !== this.document.getText(edit.range))
        throw new Error(MOVED_WORDS);
      box.setSelectionRange(start, end);
      if (!editMessageBox(box, edit.text)) throw new Error(READ_ONLY_WORDS);
    }
    return true;
  }

  async focus(): Promise<void> {
    // The window is always the active editor, and focus is the page's own.
  }

  async revealRange(range: Range): Promise<void> {
    this.reveal(range.start.line, "nearest");
  }

  async revealLine(lineNumber: number, at: RevealLineAt): Promise<void> {
    this.reveal(lineNumber, at === "top" ? "start" : at === "bottom" ? "end" : "center");
  }

  private reveal(line: number, block: ScrollLogicalPosition): void {
    this.lines[line]?.element.scrollIntoView({ block, behavior: "instant" });
  }

  async clipboardCopy(ranges?: Range[]): Promise<void> {
    const range = ranges?.[0] ?? this.selections[0];
    if (range) await copyText(this.document.getText(range));
  }

  async clipboardPaste(): Promise<void> {
    throw new Error(READ_ONLY_WORDS);
  }

  async openLink(range: Range): Promise<void> {
    const control = this.lines[range.start.line]?.element.closest<HTMLElement>(
      "a[href], button, [role='button'], [role='link'], [role='tab'], summary, label",
    );
    if (!control) throw new Error(NOTHING_TO_FOLLOW);
    control.click();
  }

  editNewNotebookCellAbove = this.unsupported("Notebook cells");
  editNewNotebookCellBelow = this.unsupported("Notebook cells");
  fold = this.unsupported("Fold");
  unfold = this.unsupported("Unfold");
  toggleBreakpoint = this.unsupported("Break point");
  toggleLineComment = this.unsupported("Comment");
  indentLine = this.unsupported("Indent");
  outdentLine = this.unsupported("Outdent");
  insertLineAfter = this.unsupported("Insert line");
  insertSnippet = this.unsupported("Snippets");
  rename = this.unsupported("Rename");
  showReferences = this.unsupported("References");
  quickFix = this.unsupported("Quick fix");
  revealDefinition = this.unsupported("Define");
  revealTypeDefinition = this.unsupported("Define type");
  showHover = this.unsupported("Hover");
  showDebugHover = this.unsupported("Debug hover");
  extractVariable = this.unsupported("Extract");
  gitAccept = this.unsupported("Git accept");
  gitRevert = this.unsupported("Git revert");
  gitStageFile = this.unsupported("Git stage");
  gitUnstageFile = this.unsupported("Git unstage");
  gitStageRange = this.unsupported("Git stage");
  gitUnstageRange = this.unsupported("Git unstage");

  private unsupported(what: string): () => Promise<void> {
    return () => Promise.reject(new Error(NOT_IN_WINDOW(what)));
  }
}
