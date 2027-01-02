import { DEFAULT_HATS } from "@shared/hats";
import { describe, expect, it } from "vitest";
import { forkPhonePage, type PhoneSeparators } from "./fork_phoneSeparators";

/**
 * Intent: the phone's Keyboard page shows the computer's saved Word separators row and saves what is typed there as the
 * computer's own field would (the ask of "iPhone hats follow the computer's word separators"). That a paired phone's
 * change reaches the computer's row is the hats part's (`PhoneJourney+Hats.swift`).
 */
const page = <Answer>(name: string, input: unknown) =>
  JSON.parse(forkPhonePage(name, JSON.stringify(input))) as Answer;

const separators = (answer: { engine?: unknown }) =>
  page<{ separators?: PhoneSeparators }>("keyboard", {
    hats: DEFAULT_HATS,
    home: "Harbour Mac",
    ...answer,
  }).separators;

describe("the phone's Word separators row", () => {
  it("shows the separators the computer saved, a space between, and hands the row back", () => {
    const row = { wordSeparators: ["_", "-"] };
    expect(separators({ engine: row })).toEqual({
      title: "Word separators",
      description:
        "Characters that join words into one identifier, as _ does in hello_world, so the whole identifier wears one hat. Type each character, with or without spaces between them.",
      text: "_ -",
      row,
    });
  });

  it("offers nothing to change until the row is read, and says to update a computer that keeps none", () => {
    const waiting = separators({});
    expect(waiting?.text).toBe("_");
    expect(waiting).not.toHaveProperty("row");
    expect(waiting).not.toHaveProperty("update");
    const older = separators({ engine: null });
    expect(older).toMatchObject({
      text: "_",
      update:
        "Update Infinitary on Harbour Mac to read and change its Cursorless word separators from here.",
    });
    expect(older).not.toHaveProperty("row");
  });

  it("saves each character typed that is not a space, once and in the order typed", () => {
    expect(page("typedSeparators", { typed: " _-  -'", row: { wordSeparators: ["_"] } })).toEqual({
      wordSeparators: ["_", "-", "'"],
    });
  });

  it("adds no row to a page that only says to update a computer without the Cursorless row", () => {
    expect(page("keyboard", { hats: null, engine: null, home: "Harbour Mac" })).toEqual({
      summary: "Update Infinitary on Harbour Mac to read and change its Cursorless hats from here.",
      update: "Update Infinitary on Harbour Mac to read and change its Cursorless hats from here.",
    });
  });
});
