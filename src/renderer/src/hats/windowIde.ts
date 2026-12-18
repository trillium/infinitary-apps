import { copyText } from "../clipboard";
import {
  type EditableTextEditor,
  FakeIDE,
  type RunMode,
  type TextEditor,
} from "../cursorless/lib-common/index";
import { NOT_IN_WINDOW, WindowEditor } from "./windowEditor";

/** Runs a window command by its id; the shell supplies it (`commandServer/runRequest.ts`). */
export type CommandRunner = (id: string) => Promise<{ ran: boolean; message: string }>;

/**
 * Cursorless's IDE for Infinitary's window (docs/talon-door.md): one editor,
 * the window's text as the last scan saw it. The members the engine reads and
 * a window has no answer to refuse in words; everything else is the engine's
 * own stand-in IDE (`FakeIDE`), which reads defaults and never fires events,
 * since the window's scan decides when hats are placed.
 */
export class WindowIde extends FakeIDE {
  runMode: RunMode = "production";
  private editor: WindowEditor | undefined;
  private runner: CommandRunner | undefined;

  constructor() {
    super();
    // The page's own clipboard, in place of the stand-in's memory.
    this.clipboard.readText = () => navigator.clipboard.readText();
    this.clipboard.writeText = (value) => copyText(value);
    this.capabilities.commands.clipboardCopy = { acceptsLocation: true } as never;
  }

  get assetsRoot(): string {
    return "";
  }

  get activeTextEditor(): TextEditor | undefined {
    return this.editor;
  }

  get activeEditableTextEditor(): EditableTextEditor | undefined {
    return this.editor;
  }

  get visibleTextEditors(): TextEditor[] {
    return this.editor ? [this.editor] : [];
  }

  /** The editor over the window's text as it is now, which every later command reads. */
  setEditor(editor: WindowEditor): void {
    this.editor = editor;
  }

  setCommandRunner(runner: CommandRunner): void {
    this.runner = runner;
  }

  getEditableTextEditor(editor: TextEditor): EditableTextEditor {
    if (editor instanceof WindowEditor) return editor;
    throw new Error(NOT_IN_WINDOW("That editor"));
  }

  /** Cursorless's custom actions: the id is a window command's, which runs as command search runs it. */
  async executeCommand<T>(command: string): Promise<T | undefined> {
    const answer = await this.runner?.(command);
    if (!answer?.ran) throw new Error(answer?.message || NOT_IN_WINDOW(command));
    // A command that opens a box focuses it after the page draws; Cursorless
    // restores the old selection once this returns, so wait for that draw.
    await new Promise<void>((settled) => requestAnimationFrame(() => setTimeout(settled, 0)));
    return undefined;
  }
}
