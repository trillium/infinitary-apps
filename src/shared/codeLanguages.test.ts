import { describe, expect, it } from "vitest";
import { CODE_LANGUAGE_ALIASES, CODE_LANGUAGE_PARSERS, codeLanguageOf } from "./codeLanguages";

/** Intent (FORK-25, approved part code-scopes): a fenced block's language word names the Cursorless language whose scopes run on it. */
describe("the language a block of code names", () => {
  it("reads the common fence words and class names", () => {
    expect(codeLanguageOf(["language-ts"])).toBe("typescript");
    expect(codeLanguageOf(["hljs", "lang-py"])).toBe("python");
    expect(codeLanguageOf(["", "bash"])).toBe("shellscript");
    expect(codeLanguageOf(["language-TSX"])).toBe("typescriptreact");
  });

  it("names none for a language the window does not parse or for no language", () => {
    expect(codeLanguageOf(["language-cobol", "constructor", "toString"])).toBeNull();
    expect(codeLanguageOf([])).toBeNull();
  });

  it("only names languages that have a grammar", () => {
    for (const id of Object.values(CODE_LANGUAGE_ALIASES))
      expect(CODE_LANGUAGE_PARSERS).toHaveProperty(id);
  });
});
