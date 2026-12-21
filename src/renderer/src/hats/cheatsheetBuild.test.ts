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

/**
 * Intent (FORK-907 part own-talon-words): the person's Talon file renames the
 * character scope, the word scope and the snippet action, and the page shows
 * those words. The entries are those of the captain's own file, typed here.
 */
const OWN_WORDS = [
  { type: "simpleScopeTypeType", id: "character", spokenForms: ["car"] },
  { type: "simpleScopeTypeType", id: "word", spokenForms: ["word"] },
  { type: "action", id: "insertSnippet", spokenForms: ["snippet"] },
];

const formsOf = (
  data: ReturnType<typeof buildCheatsheetData>,
  section: string,
  id: string,
): string[] =>
  [...data.sections.flatMap((s) => (s.id === section ? s.items : [])), ...data.boxActions]
    .filter((item) => item.id === id)
    .flatMap((item) => item.variations.map((v) => v.spokenForm));

it("shows the words of the person's own file in place of Cursorless's", () => {
  const own = buildCheatsheetData(OWN_WORDS);
  expect(formsOf(own, "scopes", "character")).toEqual(["car"]);
  expect(formsOf(own, "scopes", "word")).toEqual(["word"]);
  expect(formsOf(own, "actions", "insertSnippet").join(" ")).toContain("snippet");
  expect(formsOf(own, "actions", "insertSnippet").join(" ")).not.toContain("snip ");

  const stock = buildCheatsheetData();
  expect(formsOf(stock, "scopes", "character")).toEqual(["char"]);
  expect(formsOf(stock, "scopes", "word")).toEqual(["sub"]);
});

it("keeps every row Cursorless has for a type the person's file does not carry", () => {
  const own = buildCheatsheetData(OWN_WORDS);
  const stock = buildCheatsheetData();
  expect(own.sections.map((s) => [s.id, s.items.length])).toEqual(
    stock.sections.map((s) => [s.id, s.items.length]),
  );
  expect(own.boxActions.length).toBe(stock.boxActions.length);
});

it("shows a hat color the file renames by its own word", () => {
  const own = buildCheatsheetData([{ type: "hatColor", id: "blue", spokenForms: ["sky"] }]);
  expect(own.colors.find((item) => item.id === "blue")?.variations[0]?.spokenForm).toBe("sky");
  expect(own.colors.find((item) => item.id === "green")?.variations[0]?.spokenForm).toBe("green");
});

it("drops the row of a form the person's file turns off, and still builds the page", () => {
  const own = buildCheatsheetData([{ type: "simpleScopeTypeType", id: "word", spokenForms: [] }]);
  const scopes = own.sections.find((section) => section.id === "scopes")?.items ?? [];
  expect(scopes.some((item) => item.id === "word")).toBe(false);
  expect(scopes.some((item) => item.id === "character")).toBe(true);
});
