import { Language, Parser, Query, type Tree } from "web-tree-sitter";
import type { TextDocument, TreeSitter } from "../cursorless/lib-common/index";

/** Where the parser's own wasm and each language's grammar are read from. */
export type TreeSitterFiles = {
  /** The parser runtime's wasm file, or undefined where the library finds it itself. */
  runtime?: string;
  /** The grammar file, or its bytes, of a language id; undefined when the language is not bundled. */
  grammar(languageId: string): string | Uint8Array | undefined;
};

/** The parsed code kept per document, so a command's many queries read one parse. */
const TREES_KEPT = 24;

/**
 * Cursorless's tree-sitter over web-tree-sitter (docs/hats.md, "Code scopes").
 * A grammar is read only when a block of that language is in the window, and
 * the files are the app's own, so nothing is fetched from outside.
 */
export class WebTreeSitter implements TreeSitter {
  private ready: Promise<void> | undefined;
  private readonly languages = new Map<
    string,
    Promise<{ language: Language; parser: Parser } | null>
  >();
  private readonly loaded = new Map<string, { language: Language; parser: Parser }>();
  private readonly trees = new Map<string, { version: number; languageId: string; tree: Tree }>();

  constructor(private readonly files: TreeSitterFiles) {}

  private start(): Promise<void> {
    const { runtime } = this.files;
    this.ready ??= Parser.init(runtime ? { locateFile: () => runtime } : undefined);
    return this.ready;
  }

  loadLanguage(languageId: string): Promise<boolean> {
    let found = this.languages.get(languageId);
    if (!found) {
      found = this.read(languageId);
      this.languages.set(languageId, found);
    }
    return found.then((one) => one !== null);
  }

  private async read(languageId: string) {
    const file = this.files.grammar(languageId);
    if (file === undefined) return null;
    await this.start();
    const language = await Language.load(file);
    const parser = new Parser();
    parser.setLanguage(language);
    const one = { language, parser };
    this.loaded.set(languageId, one);
    return one;
  }

  getTree(document: TextDocument): Tree {
    const one = this.loaded.get(document.languageId);
    if (!one) throw new Error(`Language not loaded: ${document.languageId}`);
    const key = document.uri.toString();
    const held = this.trees.get(key);
    if (held && held.version === document.version && held.languageId === document.languageId)
      return held.tree;
    held?.tree.delete();
    this.trees.delete(key);
    const tree = one.parser.parse(document.getText());
    if (!tree) throw new Error(`Failed to parse document with language ${document.languageId}`);
    this.trees.set(key, { version: document.version, languageId: document.languageId, tree });
    // The oldest parse goes first; a parse holds wasm memory the garbage collector does not see.
    if (this.trees.size > TREES_KEPT) {
      const [oldest] = this.trees.keys();
      if (oldest !== undefined) {
        this.trees.get(oldest)?.tree.delete();
        this.trees.delete(oldest);
      }
    }
    return tree;
  }

  createQuery(languageId: string, source: string): Query | undefined {
    const one = this.loaded.get(languageId);
    return one ? new Query(one.language, source) : undefined;
  }
}
