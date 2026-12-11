import { describe, expect, it } from "vitest";
import { evaluateModelRule, modelUseWhenSchema } from "./modelUseWhen";

// FORK-245: a model's rule reads hours, agents at once and nobody here; shares stay on accounts.
describe("a model's Use when rule", () => {
  const now = new Date(2026, 11, 9, 14, 0);
  const facts = { now, agents: 0, hereNow: false };

  it("refuses the conditions that belong to accounts", () => {
    expect(modelUseWhenSchema.safeParse({ when: [{ k: "keep", pct: 40 }] }).success).toBe(false);
    expect(modelUseWhenSchema.safeParse({ when: [{ k: "stretch", points: 10 }] }).success).toBe(
      false,
    );
    expect(modelUseWhenSchema.safeParse({ when: [{ k: "only", who: "crew" }] }).success).toBe(
      false,
    );
    expect(modelUseWhenSchema.safeParse({ when: [{ k: "agents", max: 3 }] }).success).toBe(true);
  });

  it("allows with no rule, and says when its hours open", () => {
    expect(evaluateModelRule(undefined, facts)).toEqual({ ok: true });
    const verdict = evaluateModelRule(
      { when: [{ k: "hours", from: 23, to: 7, days: "every" }] },
      facts,
    );
    expect(verdict).toMatchObject({ ok: false, until: new Date(2026, 11, 9, 23, 0).getTime() });
  });

  it("stops at its cap of agents and never reads a preference", () => {
    const rule = { when: [{ k: "agents" as const, max: 2 }] };
    expect(evaluateModelRule(rule, { ...facts, agents: 1 }).ok).toBe(true);
    expect(evaluateModelRule(rule, { ...facts, agents: 2 }).ok).toBe(false);
  });
});
