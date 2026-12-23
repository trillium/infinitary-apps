import { describe, expect, it } from "vitest";
import {
  hasStaleMark,
  newestFact,
  noLongerAppliesLine,
  type StaleFact,
  staleFactEnglish,
  withoutStaleMark,
  withStaleMark,
} from "./staleCards";

// 1:11 AM and 2:18 AM in the test's time zone, the times on the plan card's Dec 22 case.
const AT_111 = new Date(2026, 11, 22, 1, 11).getTime();
const AT_218 = new Date(2026, 11, 22, 2, 18).getTime();

describe("the stale card's words", () => {
  it("words each fact with its time, in the app's words", () => {
    const facts: [StaleFact, string][] = [
      [{ kind: "task-closed", at: AT_111 }, "its task closed at 1:11 AM"],
      [
        { kind: "newer-card", at: AT_111 },
        "its author showed a newer card on the same task at 1:11 AM",
      ],
      [
        { kind: "captain-chose", at: AT_111, task: "dotfiles-204" },
        "you chose on another card of dotfiles-204 at 1:11 AM",
      ],
      [{ kind: "captain-wrote", at: AT_111 }, "you wrote about the same work at 1:11 AM"],
      [
        { kind: "captain-wrote", at: AT_111, task: "dotfiles-234" },
        "you wrote about dotfiles-234 at 1:11 AM",
      ],
      [
        { kind: "named-closed", at: AT_218, task: "dotfiles-234" },
        "dotfiles-234, which it names, closed at 2:18 AM",
      ],
      [
        { kind: "named-started", at: AT_218, task: "dotfiles-234" },
        "dotfiles-234, which it names, started at 2:18 AM",
      ],
      [{ kind: "day-passed", at: AT_111 }, "its last revision, at 1:11 AM, was over a day ago"],
    ];
    for (const [fact, words] of facts) expect(staleFactEnglish(fact)).toBe(words);
  });

  it("opens the ended card's line with No longer applies and saves the fact beside its English", () => {
    const ended = noLongerAppliesLine({ kind: "captain-wrote", at: AT_111 });
    expect(ended.line).toBe(
      "No longer applies: you wrote about the same work at 1:11 AM. Nothing on it waits on you.",
    );
    expect(ended.said.m).toBe("cardStaleEndedLine");
  });

  it("names the newest fact", () => {
    expect(
      newestFact([
        { kind: "captain-wrote", at: AT_111 },
        { kind: "task-closed", at: AT_218 },
      ])?.kind,
    ).toBe("task-closed");
    expect(newestFact([])).toBeUndefined();
  });

  it("puts one line at the top of a body, replaces it on a later pass and takes it out whole", () => {
    const body = "<p>Accept the check?</p>";
    const once = withStaleMark(body, { kind: "captain-wrote", at: AT_111 });
    const twice = withStaleMark(once, { kind: "task-closed", at: AT_218 });
    expect(hasStaleMark(once)).toBe(true);
    expect(twice.match(/data-inf-stale-card/g)).toHaveLength(1);
    expect(twice).toContain("its task closed at 2:18 AM");
    expect(twice.endsWith(body)).toBe(true);
    expect(withoutStaleMark(twice)).toBe(body);
  });
});
