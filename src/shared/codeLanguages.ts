/**
 * The languages whose code the window gives Cursorless's language scopes
 * ("function", "class", "key" and the rest, docs/hats.md, "Code scopes"): each
 * Cursorless language id and the tree-sitter grammar that parses it. The
 * grammars are the files of `@cursorless/tree-sitter-wasms`, bundled with the
 * app, and the queries are Cursorless's own for the same ids
 * (`src/renderer/src/cursorless/queries/`).
 */
export const CODE_LANGUAGE_PARSERS = {
  typescript: "tree-sitter-typescript",
  typescriptreact: "tree-sitter-tsx",
  javascript: "tree-sitter-javascript",
  javascriptreact: "tree-sitter-javascript",
  python: "tree-sitter-python",
  json: "tree-sitter-json",
  jsonc: "tree-sitter-json",
  css: "tree-sitter-css",
  html: "tree-sitter-html",
  shellscript: "tree-sitter-bash",
  yaml: "tree-sitter-yaml",
  go: "tree-sitter-go",
  rust: "tree-sitter-rust",
} as const satisfies Record<string, string>;

export type CodeLanguageId = keyof typeof CODE_LANGUAGE_PARSERS;

/** The names a fenced block or a viewer gives a language, by the Cursorless id each means. */
export const CODE_LANGUAGE_ALIASES: Record<string, CodeLanguageId> = {
  ts: "typescript",
  typescript: "typescript",
  tsx: "typescriptreact",
  typescriptreact: "typescriptreact",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  javascript: "javascript",
  jsx: "javascriptreact",
  javascriptreact: "javascriptreact",
  py: "python",
  python: "python",
  json: "json",
  jsonc: "jsonc",
  css: "css",
  html: "html",
  sh: "shellscript",
  bash: "shellscript",
  zsh: "shellscript",
  shell: "shellscript",
  shellscript: "shellscript",
  yaml: "yaml",
  yml: "yaml",
  go: "go",
  golang: "go",
  rust: "rust",
  rs: "rust",
};

export function isCodeLanguage(id: string): id is CodeLanguageId {
  return Object.hasOwn(CODE_LANGUAGE_PARSERS, id);
}

/**
 * The language a block of code names, from the words of its class list and
 * language attribute: `language-ts`, `lang-py`, `ts`. Null when none names a
 * language the window parses, so its words stay plain text.
 */
export function codeLanguageOf(names: readonly string[]): CodeLanguageId | null {
  for (const name of names) {
    const word = name.toLowerCase().replace(/^(language|lang)[-_:]/, "");
    const found = Object.hasOwn(CODE_LANGUAGE_ALIASES, word)
      ? CODE_LANGUAGE_ALIASES[word]
      : undefined;
    if (found) return found;
  }
  return null;
}

/** The language a file path names by its extension: `src/a.test.ts` is typescript, `Makefile` and `notes.txt` name none. */
export function codeLanguageOfPath(path: string): CodeLanguageId | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot < 1 ? null : codeLanguageOf([name.slice(dot + 1)]);
}
