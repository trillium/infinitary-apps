import { describe, expect, it } from "vitest";
import { preferWords, ruleSummary, stateTag, whyWords } from "./useWhenWords";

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
    ).toBe("full · 3 of 3");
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
    expect(whyWords({ ok: true, agents: 0, preferred: true }, night, true)).not.toMatch(/Skipped/);
  });

  it("says nothing of an end for a preference with none", () => {
    expect(preferWords(undefined)).not.toMatch(/\d/);
    expect(preferWords(Date.now() + 3_600_000)).toMatch(/\d/);
  });
});
