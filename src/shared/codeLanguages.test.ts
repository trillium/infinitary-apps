import { describe, expect, it } from "vitest";
import { codeLanguageOf, codeLanguageOfPath } from "./codeLanguages";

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
});

/** Intent (FORK-61 review): a crewmate's edit diff takes the language its tool line's path names. */
describe("the language a file path names", () => {
  it("reads the extension of the last name", () => {
    expect(codeLanguageOfPath("src/renderer/a.test.ts")).toBe("typescript");
    expect(codeLanguageOfPath("scripts/run.sh")).toBe("shellscript");
  });

  it("names none for a file with no extension, a dotfile or a language the window does not parse", () => {
    expect(codeLanguageOfPath("Makefile")).toBeNull();
    expect(codeLanguageOfPath(".json")).toBeNull();
    expect(codeLanguageOfPath(".eslintrc.json")).toBe("json");
    expect(codeLanguageOfPath("a.d/ts")).toBeNull();
    expect(codeLanguageOfPath("notes.txt")).toBeNull();
  });
});
