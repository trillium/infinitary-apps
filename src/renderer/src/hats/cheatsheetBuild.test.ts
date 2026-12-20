import { expect, it } from "vitest";
import { CHEATSHEET_DATA } from "../../../panels/cursorless/data.generated";
import { buildCheatsheetData } from "./cheatsheetBuild";

/**
 * Intent (FORK-907 part cheatsheet-panel, the approved plan): the data file the
 * panel and its card read is generated from Cursorless's own cheatsheet and the
 * window's support table, and a test fails when it is stale.
 */
it("is what the generator writes from the support table", () => {
  expect(CHEATSHEET_DATA).toEqual(JSON.parse(JSON.stringify(buildCheatsheetData())));
});

it("lists no action the window refuses, and no scout, scout all or snip make", () => {
  const spoken = [
    ...CHEATSHEET_DATA.sections.flatMap((section) => section.items),
    ...CHEATSHEET_DATA.boxActions,
  ].flatMap((item) => item.variations.map((variation) => variation.description.toLowerCase()));
  for (const refused of ["scout", "scout all", "snip make", "append", "fold", "rename", "hover"])
    expect(spoken.filter((words) => words === refused)).toEqual([]);
});
