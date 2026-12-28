import { describe, expect, it } from "vitest";
import { readsTokenFiles } from "./readsTokenFiles";

/**
 * The captain's words on FORK-1599: the setup tokens are on all the systems.
 * The sign-in card offers Use a setup token only for a computer that reads
 * token files, so a Linux computer that says so is offered it and an older one
 * that says nothing is not.
 */
const facts = {
  home: false,
  says: (id: string) => id === "linux-now",
  isMac: (id: string) => id === "older-mac",
};

describe("which computers read setup-token files", () => {
  it.each([
    ["linux-now", true],
    ["linux-before", false],
    ["older-mac", true],
  ])("%s: %s", (computer, reads) => {
    expect(readsTokenFiles(computer, facts)).toBe(reads);
  });

  it("answers for the home by its own start alone", () => {
    expect(readsTokenFiles(null, facts)).toBe(false);
    expect(readsTokenFiles(null, { ...facts, home: true })).toBe(true);
  });
});
