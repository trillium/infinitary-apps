import { describe, expect, it } from "vitest";
import { ACTION_EXCEPTIONS } from "./actionCoverage";
import { ACTIONS, type ActionName } from "./actions";
import { WORDS_DANGER, wordsPassOrigin } from "./wordsAuthority";
import { wordsSettingsLines } from "./wordsSettingsActions";

// Intent: FORK-737 part 2 - every consent and destructive channel becomes a words line, four stay outside.
describe("the Settings buttons that run on the captain's words", () => {
  it("leaves outside only the four channels with a named reason, among the consent and destructive ones", () => {
    const stay = Object.entries(ACTION_EXCEPTIONS)
      .filter(([, [ground]]) => ground === "consent" || ground === "destructive")
      .map(([channel]) => channel)
      .filter((channel) => !channel.startsWith("inf:cards:"))
      .sort();
    expect(stay).toEqual([
      "inf:app:reset-prepare",
      "inf:home-reset:start",
      "inf:secrets:decide",
      "inf:update:hold",
    ]);
  });

  it("keeps a credential channel outside unless it is a check, cancel or discover step", () => {
    const stepped = Object.entries(wordsSettingsLines)
      .filter(([name]) => /cancel|check|recheck|discover/.test(name))
      .map(([, line]) => line.change as string);
    for (const channel of stepped) expect(ACTION_EXCEPTIONS).not.toHaveProperty(channel);
    for (const channel of [
      "inf:accounts:custom:connect",
      "inf:accounts:custom:prepare",
      "inf:auth:prompt-reply",
    ])
      expect(ACTION_EXCEPTIONS).toHaveProperty(channel);
  });

  it("gives every line that reads back words the host can say before it runs", () => {
    for (const name of WORDS_DANGER) {
      const line = ACTIONS[name as ActionName];
      const sample = { args: ["x", "x"] };
      expect(name === "purge" || line.says !== undefined || line.offer !== undefined, name).toBe(
        true,
      );
      if (line.says) expect(line.says(sample).length, name).toBeGreaterThan(10);
    }
  });

  it("refuses to make or copy a client's answer link, whose key travels in its address", () => {
    const refuses = wordsSettingsLines["connector-answer-link"].refuses;
    expect(refuses?.(["zapier", "make"])).toContain("never passes through a message");
    expect(refuses?.(["zapier", "copy"])).toContain("never passes");
    expect(refuses?.(["zapier", "remove"])).toBeNull();
  });

  it("never lets a program's words change a program, though it holds every tick", () => {
    const holdsAll = () => true;
    for (const name of [
      "connector-pause",
      "connector-allowed",
      "connector-remove",
      "connector-answer-link",
    ])
      expect(
        wordsPassOrigin({ kind: "connector", service: "zapier" }, name, ["app"], holdsAll).ok,
        name,
      ).toBe(false);
  });
});
