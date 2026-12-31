import type { SecretKeepFile } from "@shared/secrets";
import { describe, expect, it } from "vitest";
import { forkAnswers } from "./fork_standIns";
import type { StandInContext } from "./standIns";

/**
 * FORK-2035's goal: in a paired browser, Save template on an ask card saves
 * the template, and a panel's Cursorless words read gets an answer, where
 * each was refused with words naming its channel. This file holds the page's
 * own answers on every change; a real browser over the door is
 * `tests/e2e/fork_browser-door-own-answers.spec.ts`.
 */

/** The page's answer to `channel`, with a first mate that answers `home`, and what the page downloaded. */
async function answerIn(channel: string, args: unknown[], home?: SecretKeepFile) {
  const asked: unknown[][] = [];
  const downloads: { name: string; text: string }[] = [];
  const kept: Promise<unknown>[] = [];
  const answers = forkAnswers((name, data) => {
    kept.push(data.text().then((text) => downloads.push({ name, text })));
    return { savedAs: name };
  });
  const context = {
    ask: async (to: string, sent: unknown[]) => {
      asked.push([to, ...sent]);
      return home;
    },
  } as unknown as StandInContext;
  const said = await Promise.resolve()
    .then(() => answers[channel]?.(args, context))
    .catch((error: Error) => error.message);
  await Promise.all(kept);
  return { said, asked, downloads };
}

describe("the fork's requests in a paired browser", () => {
  it("saves an ask's template as the first mate wrote it", async () => {
    const template = "# Fill in each value\n\n# Needs: Read charges\nSTRIPE_KEY=\n";
    expect(
      await answerIn("inf:app:save-secret-template", ["ask-pass"], { taken: false, template }),
    ).toEqual({
      said: { savedAs: "secrets-template.env" },
      asked: [["inf:secrets:keep-file", { pass: "ask-pass", template: true }]],
      downloads: [{ name: "secrets-template.env", text: template }],
    });
  });

  it("saves no file for an ask that ended, and says the first mate's words for why", async () => {
    const { said, downloads } = await answerIn("inf:app:save-secret-template", ["spent-pass"], {
      taken: false,
      words: "This card no longer asks. Nothing was saved.",
    });
    expect(said).toBe("This card no longer asks. Nothing was saved.");
    expect(downloads).toEqual([]);
  });

  it("answers that Talon's words cannot be read, and never asks the first mate for its own", async () => {
    expect(await answerIn("inf:cursorless:spoken-forms", [])).toEqual({
      said: { status: "unreadable" },
      asked: [],
      downloads: [],
    });
  });
});
