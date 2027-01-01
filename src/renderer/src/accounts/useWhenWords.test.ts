import { describe, expect, it } from "vitest";
import {
  clockWords,
  markWords,
  preferWords,
  ruleSummary,
  stateTag,
  whyWords,
} from "./useWhenWords";

// FORK-223 part rules-settings: the words a row's Use when line, tag and
// Why this account say, from the rule and the state the home reads.
const night = {
  use: "rules" as const,
  when: [
    { k: "hours" as const, from: 23, to: 7, days: "every" as const },
    { k: "keep" as const, pct: 40 },
  ],
};

describe("a row's Use when words", () => {
  it("summarizes a rule in the order its conditions were saved", () => {
    expect(ruleSummary(undefined)).toBe("always");
    expect(ruleSummary({ use: "say", when: [] })).toBe("only when I say");
    expect(ruleSummary(night)).toMatch(/11\s?PM.*7\s?AM.*40%/);
  });

  it("tags an account with what holds it, and nothing while it is allowed", () => {
    expect(stateTag({ ok: true, agents: 0, preferred: false }, night)).toBeNull();
    expect(
      stateTag({ ok: false, by: { k: "keep", pct: 40 }, agents: 0, preferred: false }, night),
    ).toBe("keeps 40%");
    expect(
      stateTag({ ok: false, by: { k: "agents", max: 3 }, agents: 3, preferred: false }, night),
    ).toBe("full\u20033 of 3");
    expect(stateTag({ ok: false, by: "say", agents: 0, preferred: false }, undefined)).toBe(
      "when you say",
    );
  });

  it("says a stretch used so far by night when the rule has hours, by day when it has none", () => {
    const by = { k: "stretch" as const, points: 10 };
    const state = { ok: false as const, by, used: 10, agents: 0, preferred: false };
    expect(
      stateTag(state, { use: "rules", when: [{ k: "hours", from: 23, to: 7, days: "every" }, by] }),
    ).toBe("10% used tonight");
    expect(stateTag(state, { use: "rules", when: [by] })).toBe("10% used today");
  });

  it("names the rule that skipped an account, and says a preferred one skips none", () => {
    expect(
      whyWords(
        { ok: false, by: { k: "agents", max: 3 }, agents: 3, preferred: false },
        night,
        false,
      ),
    ).toBe("Skipped: its limit of 3 agents at once is reached.");
    // A limit of one agent reads in the singular, in the sentence and in the rule's summary.
    expect(
      whyWords(
        { ok: false, by: { k: "agents", max: 1 }, agents: 1, preferred: false },
        night,
        false,
      ),
    ).toBe("Skipped: its limit of 1 agent at once is reached.");
    expect(ruleSummary({ use: "rules", when: [{ k: "agents", max: 1 }] })).toBe("agent: at most 1");
    expect(whyWords({ ok: true, agents: 0, preferred: true }, night, true)).not.toMatch(/Skipped/);
  });

  it("says nothing of an end for a preference with none", () => {
    expect(preferWords(undefined)).not.toMatch(/\d/);
    expect(preferWords(Date.now() + 3_600_000)).toMatch(/\d/);
  });

  it("names the cap that skips a preferred account, as its tag does", () => {
    const full = {
      ok: false as const,
      by: { k: "agents" as const, max: 3 },
      agents: 3,
      preferred: true,
    };
    expect(whyWords(full, night, true)).toBe("Skipped: its limit of 3 agents at once is reached.");
  });

  it("says what a silent, slow or failing tool left, and what the tool condition holds an account for", () => {
    const allowed = { ok: true as const, agents: 0, preferred: false };
    expect(whyWords(allowed, undefined, false, "slow")).toBe(
      "Its rules allow it now. My tool did not answer within 2 seconds, so the usual ranking decides.",
    );
    expect(whyWords(allowed, undefined, false, "silent")).toBe(
      "Its rules allow it now. My tool gave no answer, so the usual ranking decides.",
    );
    expect(whyWords(allowed, undefined, false, "failed")).toBe(
      "Its rules allow it now. My tool failed, so the usual ranking decides.",
    );
    expect(whyWords(allowed, undefined, false, "refused")).toBe(
      "Its rules allow it now. My tool is not used as saved, so the usual ranking decides.",
    );
    expect(whyWords(allowed, undefined, false, "answered")).toBe("Its rules allow it now.");
    const rule = { use: "rules" as const, when: [{ k: "tool" as const }] };
    const unlisted = {
      ok: false as const,
      by: { k: "tool" as const },
      tool: "unlisted" as const,
      agents: 0,
      preferred: false,
    };
    expect(stateTag(unlisted, rule)).toBe("not recommended");
    expect(whyWords(unlisted, rule, false)).toBe("Skipped: my tool did not recommend it.");
    expect(stateTag({ ...unlisted, tool: "silent" }, rule)).toBe("my tool is silent");
    expect(whyWords({ ...unlisted, tool: "silent" }, rule, false)).toBe(
      "Skipped: my tool gave no answer in time.",
    );
    expect(whyWords({ ...unlisted, tool: "unset" }, rule, false)).toBe(
      "Skipped: no Recommendation tool is set.",
    );
    expect(ruleSummary(rule)).toBe("my tool recommends it");
  });

  it("names the weekday of a moment that is not today, and the date past a week", () => {
    const noon = new Date(2026, 7, 19, 12).getTime();
    const day = 24 * 60 * 60 * 1000;
    expect(clockWords(noon + 3_600_000, noon)).toMatch(/^1\s?PM$/);
    expect(clockWords(noon + 2 * day, noon)).toMatch(/^Fri.*12\s?PM$/);
    expect(clockWords(noon + 9 * day, noon)).toMatch(/^Aug 28$/);
  });

  it("marks a rule for the phone in one message", () => {
    expect(markWords({ use: "say", when: [] })).toBe("Use when: only when I say");
  });
});
