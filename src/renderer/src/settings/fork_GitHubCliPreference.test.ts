import { describe, expect, it } from "vitest";
import { githubCliRowWords } from "./fork_GitHubCliPreference";

/**
 * Intent: the review of FORK-1507's proof line, "the failed-check line repeats itself and runs two sentences together":
 * each failed check says its fact once, ends its sentence, and says only what is true of the sign-in.
 */
const AT = Date.UTC(2027, 0, 2, 12, 0);

describe("the line under a computer's GitHub row", () => {
  it("names both accounts once, as two sentences, with the next try", () => {
    const words = githubCliRowWords({
      computer: null,
      host: "github.com",
      at: AT,
      outcome: {
        ok: false,
        check: "other-account",
        detail: "GitHub CLI is signed in as mona, and the present sign-in is octo",
        login: "mona",
        nextAt: AT + 60_000,
      },
    });
    expect(words).toMatch(
      /^GitHub CLI is signed in as mona, and the present sign-in is octo\. The present sign-in stays\. Trying again at .+\.$/,
    );
    expect(words.match(/signed in as/g)).toHaveLength(1);
  });

  it("says a plain check once and ends it before the next try", () => {
    const words = githubCliRowWords({
      computer: "mini1",
      host: "github.com",
      at: AT,
      outcome: {
        ok: false,
        check: "gh-missing",
        detail: "GitHub CLI is not installed on this computer",
        nextAt: AT + 60_000,
      },
    });
    expect(words).toMatch(
      /^GitHub CLI is not installed\. The present sign-in stays\. Trying again at .+\.$/,
    );
  });

  it("does not say the sign-in stays when it was already replaced and only the old token remains", () => {
    const words = githubCliRowWords({
      computer: null,
      host: "github.com",
      at: AT,
      outcome: { ok: false, check: "token-remains", detail: "the saved token is still held" },
    });
    expect(words).toBe(
      "The sign-in now goes through GitHub CLI. The old saved token is still to be deleted.",
    );
  });
});
