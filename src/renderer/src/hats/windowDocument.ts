import { URI } from "vscode-uri";
import { InMemoryTextLine } from "../cursorless/lib-common/ide/inMemoryTextEditor/InMemoryTextLine";
import { Position, Range, type TextDocument, type TextLine } from "../cursorless/lib-common/index";

/**
 * The read-only text of the window's own prose, of one card's or panel's page,
 * or of one block of code, as a document whose offsets count through
 * `getText()`, as the engine's searches of the whole text do. It reads no
 * page, so the phone's hats engine ranks the words it read off the screen in
 * the same document (`ios/Infinitary/HatsRuntime`).
 */
export class WindowDocument implements TextDocument {
  /**
   * Whether the words that name an empty box show as text. They do only while
   * hats are allocated, which tokenizes them; a command reads them as no text,
   * since a hint is never text (docs/hats.md, "Empty boxes").
   */
  exposed = false;

  readonly uri: URI;
  readonly filename: string;
  readonly eol = "LF" as const;
  /** The words as a version number: the engine's tree-sitter cache is keyed by it, so changed code is read again. */
  readonly version: number;
  /** Where each line starts in `getText()`, and how long it is, for the text as shown now and as hidden, since a hint counts only while exposed. */
  private readonly counted: Record<"shown" | "hidden", { starts: number[]; length: number }>;

  private get count() {
    return this.counted[this.exposed ? "shown" : "hidden"];
  }

  constructor(
    /** A line that names an empty text box carries `empty`; the phone's lines never do. */
    private readonly lines: readonly { readonly text: string; readonly empty?: object }[],
    /** Prose and a block of code that names no language are plain text; a block that names one is in it. */
    readonly languageId = "plaintext",
    id = "window",
  ) {
    this.uri = URI.parse(`infinitary://${id.replace(":", "/")}`);
    this.filename = id;
    const countOf = (exposed: boolean) => {
      let next = 0;
      const starts = lines.map((line) => {
        const start = next;
        next += (line.empty && !exposed ? 0 : line.text.length) + 1;
        return start;
      });
      return { starts, length: Math.max(next - 1, 0) };
    };
    this.counted = { shown: countOf(true), hidden: countOf(false) };
    let hash = 0;
    if (languageId !== "plaintext")
      for (const line of lines)
        for (let at = 0; at <= line.text.length; at++)
          hash = (Math.imul(hash, 31) + (line.text.charCodeAt(at) || 10)) | 0;
    this.version = hash;
  }

  get lineCount(): number {
    return this.lines.length;
  }

  private textOf(index: number): string {
    const line = this.lines[index];
    return !line || (line.empty && !this.exposed) ? "" : line.text;
  }

  get range(): Range {
    const last = Math.max(this.lines.length - 1, 0);
    return new Range(0, 0, last, this.textOf(last).length);
  }

  lineAt(lineOrPosition: number | Position): TextLine {
    const index = typeof lineOrPosition === "number" ? lineOrPosition : lineOrPosition.line;
    const clamped = Math.min(Math.max(index, 0), Math.max(this.lines.length - 1, 0));
    const last = clamped === this.lines.length - 1;
    return new InMemoryTextLine(
      clamped,
      this.count.starts[clamped] ?? 0,
      this.textOf(clamped),
      last ? undefined : "\n",
    );
  }

  offsetAt({ line, character }: Position): number {
    if (line < 0) return 0;
    const start = this.count.starts[line];
    if (start === undefined) return this.count.length;
    return start + Math.min(Math.max(character, 0), this.textOf(line).length);
  }

  positionAt(offset: number): Position {
    const { starts, length } = this.count;
    const inText = Math.min(Math.max(offset, 0), length);
    const line = Math.max(
      starts.findLastIndex((start) => start <= inText),
      0,
    );
    return new Position(line, inText - (starts[line] ?? 0));
  }

  getText(range?: Range): string {
    if (!range) return this.lines.map((_, index) => this.textOf(index)).join("\n");
    const out: string[] = [];
    for (let at = range.start.line; at <= range.end.line; at++) {
      const text = this.textOf(at);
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
