import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { CODE_LANGUAGE_PARSERS, type CodeLanguageId } from "@shared/codeLanguages";
import { describe, expect, it } from "vitest";
import { FakeIDE, Position, type ScopeType } from "../cursorless/lib-common/index";
import { LanguageDefinition } from "../cursorless/lib-engine/languages/LanguageDefinition";
import type { HatLine } from "../hats/hatTargets";
import { SLOT_SPAN, WindowEditor } from "../hats/windowEditor";
import { WebTreeSitter } from "./webTreeSitter";

const require = createRequire(import.meta.url);
const wasmFolder = join(
  dirname(require.resolve("@cursorless/tree-sitter-wasms/package.json")),
  "out",
);
const queriesFolder = join(__dirname, "../cursorless/queries");

const treeSitter = new WebTreeSitter({
  grammar: (languageId) =>
    languageId in CODE_LANGUAGE_PARSERS
      ? readFileSync(
          join(wasmFolder, `${CODE_LANGUAGE_PARSERS[languageId as CodeLanguageId]}.wasm`),
        )
      : undefined,
});
const provider = {
  onChanges: () => ({ dispose: () => {} }),
  readQuery: async (name: string) => {
    try {
      return readFileSync(join(queriesFolder, name), "utf8");
    } catch {
      return undefined;
    }
  },
};

function codeEditor(languageId: string, code: string): WindowEditor {
  const lines = code.split("\n").map(
    (text, at): HatLine => ({
      text,
      owner: {},
      ownerText: text,
      ownerBase: 0,
      segments: [],
      field: null,
      inFrame: null,
      fontPx: 14,
      shown: { from: 0, to: text.length },
      top: at * 20,
      left: 0,
      yShift: 0,
    }),
  );
  return new WindowEditor(
    lines,
    lines.map((_, at) => at * SLOT_SPAN),
    0,
    "code:test",
    languageId,
  );
}

/** Intent: FORK-25 part code-scopes: Cursorless's own queries and the bundled grammars find "function", "class" and "key" scopes in a block of code. */
const SAMPLES: { language: CodeLanguageId; scope: string; code: string; found: string }[] = [
  {
    language: "typescript",
    scope: "namedFunction",
    code: "function add(a: number) {\n  return a + 1;\n}",
    found: "function add(a: number) {\n  return a + 1;\n}",
  },
  {
    language: "typescriptreact",
    scope: "namedFunction",
    code: "function View() {\n  return <b />;\n}",
    found: "function View() {\n  return <b />;\n}",
  },
  {
    language: "javascript",
    scope: "namedFunction",
    code: "function add(a) {\n  return a + 1;\n}",
    found: "function add(a) {\n  return a + 1;\n}",
  },
  {
    language: "javascriptreact",
    scope: "namedFunction",
    code: "function view() {\n  return <b />;\n}",
    found: "function view() {\n  return <b />;\n}",
  },
  {
    language: "python",
    scope: "namedFunction",
    code: "def add(a):\n    return a + 1",
    found: "def add(a):\n    return a + 1",
  },
  { language: "json", scope: "collectionKey", code: '{\n  "name": "x"\n}', found: '"name": "x"' },
  {
    language: "jsonc",
    scope: "collectionKey",
    code: '{\n  // note\n  "name": "x"\n}',
    found: '"name": "x"',
  },
  { language: "css", scope: "name", code: "a {\n  color: red;\n}", found: "color: red;" },
  { language: "html", scope: "xmlElement", code: "<p>hi</p>", found: "<p>hi</p>" },
  {
    language: "shellscript",
    scope: "namedFunction",
    code: "run() {\n  echo hi\n}",
    found: "run() {\n  echo hi\n}",
  },
  { language: "yaml", scope: "collectionKey", code: "name: x\nother: y", found: "name: x" },
  {
    language: "go",
    scope: "namedFunction",
    code: "func add(a int) int {\n\treturn a + 1\n}",
    found: "func add(a int) int {\n\treturn a + 1\n}",
  },
  {
    language: "rust",
    scope: "namedFunction",
    code: "fn add(a: i32) -> i32 {\n    a + 1\n}",
    found: "fn add(a: i32) -> i32 {\n    a + 1\n}",
  },
];

describe("language scopes over the bundled grammars", () => {
  it.each(SAMPLES)(
    "finds the $scope scope of $language code",
    async ({ language, scope, code, found }) => {
      const ide = new FakeIDE();
      const definition = await LanguageDefinition.create(ide, provider, treeSitter, language);
      expect(definition, `queries of ${language} load`).toBeDefined();
      const handler = definition?.getScopeHandler({ type: scope } as ScopeType);
      expect(handler, `${language} has ${scope}`).toBeDefined();
      const editor = codeEditor(language, code);
      const texts = [...(handler?.generateScopes(editor, new Position(0, 0), "forward") ?? [])].map(
        (one) => editor.document.getText(one.domain),
      );
      expect(texts[0]).toBe(found);
    },
  );

  it("does not load a language the window does not bundle", async () => {
    expect(await treeSitter.loadLanguage("cobol")).toBe(false);
  });
});
