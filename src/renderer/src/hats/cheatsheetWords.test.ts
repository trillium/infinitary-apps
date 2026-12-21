import { expect, it } from "vitest";
import { presentCheatsheet } from "./cheatsheetWords";

/** Intent (FORK-907 part own-talon-words): a file that was read shows as the person's words; any other answer keeps Cursorless's with the reason. */
it("builds the page from a file that was read", () => {
  const read = presentCheatsheet({
    status: "read",
    entries: [{ type: "simpleScopeTypeType", id: "character", spokenForms: ["car"] }],
  });
  expect(read.words).toBe("own");
  if (read.words !== "own") return;
  const scopes = read.data.sections.find((section) => section.id === "scopes");
  expect(scopes?.items.find((item) => item.id === "character")?.variations[0]?.spokenForm).toBe(
    "car",
  );
});

it("says why the defaults stay when there is no readable file", () => {
  expect(presentCheatsheet({ status: "missing" })).toEqual({ words: "default", reason: "missing" });
  expect(presentCheatsheet({ status: "unreadable" })).toEqual({
    words: "default",
    reason: "unreadable",
  });
});
