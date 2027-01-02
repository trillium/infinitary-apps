import { afterEach, describe, expect, it, vi } from "vitest";
import { countWords } from "./numbers";

/** A panel frame's document as it is born, naming the locale its numbers take. */
function frameDocumentIn(locale: string) {
  vi.stubGlobal("document", {
    documentElement: { getAttribute: (name: string) => (name === "data-locale" ? locale : null) },
  });
}

// docs/i18n.md, "Formats": every number the app writes for a person takes the app's language's forms.
describe("countWords", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("groups a count's digits as the frame document's locale does", () => {
    frameDocumentIn("de");
    expect(countWords(1234)).toBe("1.234");
    frameDocumentIn("en-US");
    expect(countWords(1234)).toBe("1,234");
  });
});
