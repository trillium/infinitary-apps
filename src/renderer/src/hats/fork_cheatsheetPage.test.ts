import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCheatsheetData } from "./cheatsheetBuild";
import { cheatsheetPageHtml } from "./fork_cheatsheetPage";

/**
 * FORK-1936, the captain's words: the Cursorless cheatsheet is "an HTML page as
 * per the way that cursorless normally does it", served over HTTP. The page is
 * Cursorless's own template holding what the window answers. FORK-1757 found the
 * window's refused snippet note naming "snip make" though the person's Talon file
 * says "snippet make"; the page names every refused action in the file's words.
 */
const TEMPLATE = readFileSync(
  resolve(__dirname, "../../../../scripts/fork_cursorless-cheatsheet/template.html"),
  "utf8",
);

/** The entries of the captain's own Talon file that rename Cursorless's words, typed from it. */
const OWN_WORDS = [
  { type: "action", id: "generateSnippet", spokenForms: ["snippet make"] },
  { type: "action", id: "insertSnippet", spokenForms: ["snippet"] },
  { type: "simpleScopeTypeType", id: "character", spokenForms: ["car"] },
  { type: "simpleScopeTypeType", id: "word", spokenForms: ["word"] },
];

type Section = {
  id: string;
  name: string;
  items: { id: string; variations: { spokenForm: string }[] }[];
};

/** The sections the page's own script hands Cursorless's page, read back out of the HTML. */
function sectionsOf(html: string): Section[] {
  const script =
    /<script id="cheatsheet-data">document\.cheatsheetInfo = ([\s\S]*?);<\/script>/.exec(html);
  if (!script?.[1]) throw new Error("the page has no cheatsheet-data script");
  return (JSON.parse(script[1]) as { sections: Section[] }).sections;
}

const formsIn = (sections: Section[], section: string) =>
  (sections.find((s) => s.id === section)?.items ?? []).flatMap((item) =>
    item.variations.map((variation) => variation.spokenForm),
  );

describe("the cheatsheet page", () => {
  it("is Cursorless's page with the window's sections in Cursorless's order, then the window's own", () => {
    const sections = sectionsOf(cheatsheetPageHtml(TEMPLATE, buildCheatsheetData(OWN_WORDS)));
    expect(sections.map((section) => section.id)).toEqual([
      "actions",
      "boxActions",
      "destinations",
      "scopes",
      "modifiers",
      "pairedDelimiters",
      "specialMarks",
      "compoundTargets",
      "colors",
      "hatModeKeys",
      "refused",
    ]);
  });

  it("names the refused actions in the person's own words, and Cursorless's without a file", () => {
    const own = sectionsOf(cheatsheetPageHtml(TEMPLATE, buildCheatsheetData(OWN_WORDS)));
    expect(formsIn(own, "refused")).toContain("snippet make");
    expect(formsIn(own, "refused")).not.toContain("snip make");
    expect(formsIn(own, "scopes")).toContain("car");

    const stock = sectionsOf(cheatsheetPageHtml(TEMPLATE, buildCheatsheetData()));
    expect(formsIn(stock, "refused")).toContain("snip make");
    expect(formsIn(stock, "scopes")).toContain("char");
  });

  it("lists no refused action among the ones that work", () => {
    const sections = sectionsOf(cheatsheetPageHtml(TEMPLATE, buildCheatsheetData(OWN_WORDS)));
    const working = [...formsIn(sections, "actions"), ...formsIn(sections, "boxActions")];
    for (const refused of formsIn(sections, "refused"))
      expect(working.filter((form) => form.startsWith(refused))).toEqual([]);
  });

  it("keeps a spoken form's angle brackets inside the data script", () => {
    const html = cheatsheetPageHtml(TEMPLATE, buildCheatsheetData());
    const script = /<script id="cheatsheet-data">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";
    expect(script).not.toContain("<");
    expect(formsIn(sectionsOf(html), "actions")).toContain("take <target>");
  });

  it("refuses a template that is not Cursorless's page", () => {
    expect(() => cheatsheetPageHtml("<html></html>", buildCheatsheetData())).toThrow(
      /cheatsheet-data/,
    );
  });
});
