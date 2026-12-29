import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { readSpokenForms } from "./spokenForms";

/**
 * Intent (FORK-907 part own-talon-words): the window reads Talon's file in the
 * home of the computer it runs on, and says whether there is one, never
 * throwing, so the page shows Cursorless's own words with the reason.
 */
let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "cursorless-home-"));
});
afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

const writeState = async (text: string) => {
  await mkdir(join(home, ".cursorless"), { recursive: true });
  await writeFile(join(home, ".cursorless", "state.json"), text);
};

it("reads the entries cursorless-talon wrote", async () => {
  await writeState(
    JSON.stringify({
      version: 0,
      spokenForms: [
        { type: "action", id: "insertSnippet", spokenForms: ["snippet"] },
        { type: "simpleScopeTypeType", id: "character", spokenForms: ["car"] },
      ],
    }),
  );
  expect(await readSpokenForms(home)).toEqual({
    status: "read",
    entries: [
      { type: "action", id: "insertSnippet", spokenForms: ["snippet"] },
      { type: "simpleScopeTypeType", id: "character", spokenForms: ["car"] },
    ],
  });
});

it("says missing where Talon never wrote the file", async () => {
  expect(await readSpokenForms(home)).toEqual({ status: "missing" });
});

it("says unreadable for text that is not Talon's spoken forms", async () => {
  await writeState("{ not json");
  expect(await readSpokenForms(home)).toEqual({ status: "unreadable" });
  await writeState(JSON.stringify({ version: 0, spokenForms: [{ type: "action" }] }));
  expect(await readSpokenForms(home)).toEqual({ status: "unreadable" });
});

it("says unreadable for a folder where the file should be", async () => {
  await mkdir(join(home, ".cursorless", "state.json"), { recursive: true });
  expect(await readSpokenForms(home)).toEqual({ status: "unreadable" });
});
