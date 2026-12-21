import { expect, it } from "vitest";
import { CHEATSHEET_DATA } from "../../../panels/cursorless/data.generated";
import { buildCheatsheetData } from "./cheatsheetBuild";
import { ACTION_SUPPORT } from "./cursorlessSupport";

/**
 * Intent (FORK-907 part cheatsheet-panel, the approved plan): the data file the
 * panel and its card read is generated from Cursorless's own cheatsheet and the
 * window's support table, and a test fails when it is stale.
 */
it("is what the generator writes from the support table", () => {
  expect(CHEATSHEET_DATA).toEqual(JSON.parse(JSON.stringify(buildCheatsheetData())));
});

it("lists only actions the window answers, and no scout all or snip make", () => {
  const actions = CHEATSHEET_DATA.sections.find((section) => section.id === "actions")?.items ?? [];
  const rows = ACTION_SUPPORT as Readonly<Record<string, { where: string } | undefined>>;
  const listed = [...actions, ...CHEATSHEET_DATA.boxActions];
  expect(listed.length).toBeGreaterThan(0);
  expect(listed.filter((item) => !rows[item.id] || rows[item.id]?.where === "none")).toEqual([]);

  const spoken = listed.flatMap((item) =>
    item.variations.map((variation) => variation.spokenForm.toLowerCase()),
  );
  for (const refused of ["scout all", "snip make", "append", "fold", "rename", "hover"])
    expect(spoken.filter((words) => words.startsWith(refused))).toEqual([]);
});
