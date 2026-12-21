import { openCardFind, setCardFindWords } from "../cards/cardFind";
import { copyText } from "../clipboard";
import {
  type EditableTextEditor,
  type Event,
  FakeIDE,
  type FlashDescriptor,
  type GeneralizedRange,
  type RunMode,
  type TextDocumentChangeEvent,
  type TextEditor,
} from "../cursorless/lib-common/index";
import type { SharedRanking } from "../cursorless/lib-engine/util/allocateHats/getRankedTokens";
import { type CardBoxes, cardRectsNow } from "./frameActs";
import {
  BoxEditor,
  focusIsOther,
  NOT_IN_WINDOW,
  noteBoxOpened,
  returnCursorToStart,
  WindowEditor,
} from "./windowEditor";
import { clearHighlight, flash, highlight } from "./windowFlash";

/** Runs a window command by its id; the shell supplies it (`commandServer/runRequest.ts`). */
export type CommandRunner = (id: string) => Promise<{ ran: boolean; message: string }>;

/** The editors of the window as the last placement made them (`hatAllocator.ts`). */
export type WindowEditors = {
  page: WindowEditor | null;
  /** Each block of code in the window or a card's page, a file of its own in its language. */
  code?: readonly WindowEditor[];
  boxes: readonly BoxEditor[];
  /** The editor the hats were ranked from. */
  nearest: TextEditor;
  /** Set when blocks of code stand beside prose: the editors whose words rank as one list. */
  sharedRanking?: SharedRanking;
};

/**
 * Cursorless's IDE for Infinitary's window (docs/talon-door.md): the page's
 * read-only text and each text box are editors, as the last placement saw
 * them. The members the engine reads and a window has no answer to refuse in
 * words; the rest is the engine's own stand-in IDE (`FakeIDE`), which reads
 * defaults, since the window's scan decides when hats are placed. Its
 * configuration holds Settings' word separators (`configureEngine` in
 * `hatAllocator.ts`) and VS Code's defaults otherwise.
 */
export class WindowIde extends FakeIDE {
  runMode: RunMode = "production";
  private editors: WindowEditors | undefined;
  private runner: CommandRunner | undefined;
  private clipboardText = "";
  private readonly listeners = new Set<(event: TextDocumentChangeEvent) => void>();

  constructor() {
    super();
    // The page's own clipboard, in place of the stand-in's memory; the page never reads the
    // clipboard itself, so a paste reads what the main process saw when the request began.
    this.clipboard.readText = async () => this.clipboardText;
    // An empty box's hat is empty text; copying it must leave the person's clipboard alone.
    this.clipboard.writeText = async (value) => {
      if (value !== "") await copyText(value);
    };
    this.onDidChangeTextDocument = ((listener: (event: TextDocumentChangeEvent) => void) => {
      this.listeners.add(listener);
      return { dispose: () => this.listeners.delete(listener) };
    }) as Event<TextDocumentChangeEvent>;
    this.emitDidChangeTextDocument = (event) => {
      for (const listener of [...this.listeners]) listener(event);
    };
  }

  get assetsRoot(): string {
    return "";
  }

  get activeTextEditor(): TextEditor | undefined {
    const all = this.visibleTextEditors;
    const focused = typeof document === "undefined" ? null : document.activeElement;
    const focusedEditor = all.find(
      (editor) => "field" in editor && (editor as BoxEditor).field === focused,
    );
    if (focusedEditor) return focusedEditor;
    // Focus the engine does not edit is never stood in for by another box.
    // The door refuses a cursor named another way; the engine would otherwise answer Done.
    if (focusIsOther(focused)) return undefined;
    return this.editors?.nearest ?? all[0];
  }

  get activeEditableTextEditor(): EditableTextEditor | undefined {
    return this.activeTextEditor as EditableTextEditor | undefined;
  }

  get visibleTextEditors(): TextEditor[] {
    return this.editors
      ? [
          ...(this.editors.page ? [this.editors.page] : []),
          ...(this.editors.code ?? []),
          ...this.editors.boxes,
        ]
      : [];
  }

  /** The editors over the window's text as it is now, which every later command reads. */
  setEditors(editors: WindowEditors): void {
    this.editors = editors;
  }

  setCommandRunner(runner: CommandRunner): void {
    this.runner = runner;
  }

  /** What the clipboard held when the request began, for a paste. */
  setClipboard(text: string): void {
    this.clipboardText = text;
  }

  getEditableTextEditor(editor: TextEditor): EditableTextEditor {
    // Any editor the window made: an older one refuses text that moved, in words, by itself.
    if (editor instanceof WindowEditor || editor instanceof BoxEditor)
      return editor as EditableTextEditor;
    throw new Error(NOT_IN_WINDOW("That editor"));
  }

  async flashRanges(descriptors: FlashDescriptor[]): Promise<void> {
    for (const { editor, range, style } of descriptors)
      flash(
        [...rectsOf(editor, range), ...(await cardBoxesOf(editor, range)).flatMap(cardRectsNow)],
        style,
      );
  }

  async setHighlightRanges(
    id: string | undefined,
    editor: TextEditor,
    ranges: GeneralizedRange[],
  ): Promise<void> {
    if (ranges.length === 0) clearHighlight(id ?? "", editor.id);
    else {
      const said = editor instanceof BoxEditor ? editor.document.text : null;
      // A card's page measures its own words once; each draw places them by the frame's position then, and drops them once the page reads again.
      const inCards = (await Promise.all(ranges.map((range) => cardBoxesOf(editor, range)))).flat();
      highlight(id ?? "", editor.id, () =>
        // Words the text no longer holds where the range named them are not highlighted.
        editor instanceof BoxEditor && editor.document.text !== said
          ? []
          : [
              ...ranges.flatMap((range) => rectsOf(editor, range)),
              ...inCards.flatMap(cardRectsNow),
            ],
      );
    }
  }

  /**
   * Scout runs Find in this card as its key does, so wherever Find is refused
   * scout is refused in Find's own words, and no Find is left open for the next
   * card to show with the words in it.
   */
  async findInDocument(query: string): Promise<void> {
    const answer = await this.runner?.("cards.find");
    if (!answer?.ran) throw new Error(answer?.message || NOT_IN_WINDOW("scout"));
    setCardFindWords(query);
    // Find's field drew and selected its old words before the runner answered;
    // opening it again, already open, selects these as ⌘F leaves its words.
    openCardFind(false);
  }

  findInWorkspace(): Promise<void> {
    return Promise.reject(new Error(NOT_IN_WINDOW("scout all")));
  }

  /** Cursorless's custom actions: the id is a window command's, which runs as command search runs it. */
  async executeCommand<T>(command: string): Promise<T | undefined> {
    const before = document.activeElement;
    const answer = await this.runner?.(command);
    if (!answer?.ran) throw new Error(answer?.message || NOT_IN_WINDOW(command));
    // A command that opens a box focuses it after the page draws; Cursorless
    // restores the old selection once this returns, so wait for that draw.
    await new Promise<void>((settled) => requestAnimationFrame(() => setTimeout(settled, 0)));
    const after = document.activeElement;
    const movedFocus = after !== null && after !== before && after !== document.body;
    // Focus a command took to a box, a button, a card or a menu stays there, as the put-back Cursorless asks for next is skipped; a command that left focus alone gives the cursor back.
    if (movedFocus) noteBoxOpened(after);
    else returnCursorToStart();
    return undefined;
  }
}

async function cardBoxesOf(editor: TextEditor, range: GeneralizedRange): Promise<CardBoxes[]> {
  return editor instanceof WindowEditor ? editor.cardBoxesOf(range) : [];
}

function rectsOf(editor: TextEditor, range: GeneralizedRange): DOMRect[] {
  return editor instanceof WindowEditor || "rectsOf" in editor
    ? (editor as WindowEditor).rectsOf(range)
    : [];
}
