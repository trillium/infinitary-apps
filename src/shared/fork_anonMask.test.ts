import { describe, expect, it } from "vitest";
import { anonMasker } from "./fork_anonMask";

/**
 * The ask: an anon mode that hides account names and email addresses in
 * the window, its cards and its panels, so a screenshot can be shared
 * (docs/fork_anon-mode.md). Stand-in names only: no real account's.
 */
const mask = anonMasker({
  addresses: [
    { find: "sharedclaude1@example.com", as: "Account 1" },
    { find: "sharedclaude2@example.com", as: "Account 2" },
  ],
  words: [
    { find: "sharedclaude1", as: "Account 1" },
    { find: "sharedclaude2", as: "Account 2" },
    { find: "sharedclaude", as: "Account 3" },
    { find: "kfarrow", as: "•••" },
    { find: "Kim Farrow", as: "•••" },
  ],
});

describe("anonMasker", () => {
  it("writes a known sign-in address and its account's name as the account's alias, in any letter case", () => {
    expect(mask("sharedclaude2@example.com ran low, so crew work moved to SharedClaude1.")).toBe(
      "Account 2 ran low, so crew work moved to Account 1.",
    );
    expect(mask("Signed in as SHAREDCLAUDE1@EXAMPLE.COM")).toBe("Signed in as Account 1");
  });

  it("hides an address no account has, its person and its domain alike", () => {
    expect(mask("Forward it to kim.farrow+notes@work.example.org, please")).toBe(
      "Forward it to •••@•••, please",
    );
    expect(mask("jsharedclaude1@example.com")).toBe("•••@•••");
    expect(mask("sharedclaude1@example.com.au")).toBe("•••@•••");
  });

  it("prefers the longer of two names that start at one place", () => {
    expect(mask("sharedclaude2 and sharedclaude")).toBe("Account 2 and Account 3");
  });

  it("hides names as whole words only", () => {
    expect(mask("kfarrows and xkfarrow stay; kfarrow goes")).toBe(
      "kfarrows and xkfarrow stay; ••• goes",
    );
    expect(mask("Commits by Kim Farrow (kfarrow)")).toBe("Commits by ••• (•••)");
  });

  it("hides the user folder of a home path, as the known name's alias or as hidden", () => {
    expect(mask("/Users/kfarrow/Projects/site")).toBe("/Users/•••/Projects/site");
    expect(mask("/home/sharedclaude1/work")).toBe("/home/Account 1/work");
    expect(mask("C:\\Users\\someone\\Desktop")).toBe("C:\\Users\\•••\\Desktop");
  });

  it("leaves text that names nobody as written", () => {
    for (const line of ["Crew work moved to another account.", "Account 2", "a@b", "v1.2.3"])
      expect(mask(line)).toBe(line);
  });

  it("skips a name too short or all digits to hide as words, and one that is its own alias", () => {
    const short = anonMasker({
      addresses: [],
      words: [
        { find: "jo", as: "•••" },
        { find: "2024", as: "•••" },
        { find: "Account 1", as: "Account 1" },
      ],
    });
    expect(short("jo wrote 2024 notes on Account 1")).toBe("jo wrote 2024 notes on Account 1");
  });
});
