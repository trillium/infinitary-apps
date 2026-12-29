import bash from "@cursorless/tree-sitter-wasms/out/tree-sitter-bash.wasm?url";
import css from "@cursorless/tree-sitter-wasms/out/tree-sitter-css.wasm?url";
import go from "@cursorless/tree-sitter-wasms/out/tree-sitter-go.wasm?url";
import html from "@cursorless/tree-sitter-wasms/out/tree-sitter-html.wasm?url";
import javascript from "@cursorless/tree-sitter-wasms/out/tree-sitter-javascript.wasm?url";
import json from "@cursorless/tree-sitter-wasms/out/tree-sitter-json.wasm?url";
import python from "@cursorless/tree-sitter-wasms/out/tree-sitter-python.wasm?url";
import rust from "@cursorless/tree-sitter-wasms/out/tree-sitter-rust.wasm?url";
import tsx from "@cursorless/tree-sitter-wasms/out/tree-sitter-tsx.wasm?url";
import typescript from "@cursorless/tree-sitter-wasms/out/tree-sitter-typescript.wasm?url";
import yaml from "@cursorless/tree-sitter-wasms/out/tree-sitter-yaml.wasm?url";
import { CODE_LANGUAGE_PARSERS, isCodeLanguage } from "@shared/codeLanguages";
import runtimeUrl from "web-tree-sitter/web-tree-sitter.wasm?url";
import type { Disposable, RawTreeSitterQueryProvider } from "../cursorless/lib-common/index";
import { WebTreeSitter } from "./webTreeSitter";

/** The grammar files the build carries, by the parser name `CODE_LANGUAGE_PARSERS` gives each language. */
const GRAMMAR_FILES: Record<
  (typeof CODE_LANGUAGE_PARSERS)[keyof typeof CODE_LANGUAGE_PARSERS],
  string
> = {
  "tree-sitter-bash": bash,
  "tree-sitter-css": css,
  "tree-sitter-go": go,
  "tree-sitter-html": html,
  "tree-sitter-javascript": javascript,
  "tree-sitter-json": json,
  "tree-sitter-python": python,
  "tree-sitter-rust": rust,
  "tree-sitter-tsx": tsx,
  "tree-sitter-typescript": typescript,
  "tree-sitter-yaml": yaml,
};

/** The tree-sitter the window's engine parses code blocks with. */
export const windowTreeSitter = new WebTreeSitter({
  runtime: runtimeUrl,
  grammar: (languageId) =>
    isCodeLanguage(languageId) ? GRAMMAR_FILES[CODE_LANGUAGE_PARSERS[languageId]] : undefined,
});

const noDisposal: Disposable = { dispose: () => {} };

/** Cursorless's own queries for the bundled languages, each read when its language is first met. */
const QUERIES = import.meta.glob<string>("../cursorless/queries/*.scm", {
  query: "?raw",
  import: "default",
});

export const windowQueryProvider: RawTreeSitterQueryProvider = {
  onChanges: () => noDisposal,
  readQuery: async (name) => QUERIES[`../cursorless/queries/${name}`]?.(),
};
