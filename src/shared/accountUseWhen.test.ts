import { describe, expect, it } from "vitest";
import {
  type AccountUseWhen,
  accountUseWhenSchema,
  evaluateUseWhen,
  longestWindowLeft,
  preferHolds,
  stretchStart,
  type UseWhenFacts,
} from "./accountUseWhen";

/** FORK-223 part rules-engine: what each Use when condition allows, in the first mate's computer's time. */

const at = (day: number, hour: number, minute = 0) => new Date(2026, 7, day, hour, minute);
// 2026-08-17 is a Monday, 22 a Saturday, 23 a Sunday.
const facts = (patch: Partial<UseWhenFacts> = {}): UseWhenFacts => ({
  now: at(19, 14),
  kind: "crew",
  preferred: false,
  agents: 0,
  hereNow: false,
  ...patch,
});
const rule = (...when: AccountUseWhen["when"]): AccountUseWhen => ({ use: "rules", when });

describe("evaluateUseWhen", () => {
  it("serves an account By the rules with no condition, always", () => {
    expect(evaluateUseWhen(undefined, facts()).ok).toBe(true);
    expect(evaluateUseWhen(rule(), facts({ kind: "firstmate" })).ok).toBe(true);
  });

  it("holds hours that run past midnight to the day they start on", () => {
    const weekdayNights = rule({ k: "hours", from: 22, to: 6, days: "weekdays" });
    // Friday 23:00 starts a weekday stretch, which runs through Saturday 3:00.
    expect(evaluateUseWhen(weekdayNights, facts({ now: at(21, 23) })).ok).toBe(true);
    expect(evaluateUseWhen(weekdayNights, facts({ now: at(22, 3) })).ok).toBe(true);
    // Saturday 23:00 starts a weekend stretch, and Sunday 3:00 belongs to it.
    expect(evaluateUseWhen(weekdayNights, facts({ now: at(22, 23) })).ok).toBe(false);
    expect(evaluateUseWhen(weekdayNights, facts({ now: at(23, 3) })).ok).toBe(false);
    // Monday 3:00 belongs to Sunday's stretch, which is not a weekday.
    expect(evaluateUseWhen(weekdayNights, facts({ now: at(24, 3) })).ok).toBe(false);
    // Monday 22:00 opens again.
    expect(evaluateUseWhen(weekdayNights, facts({ now: at(24, 22) })).ok).toBe(true);
  });

  it("names when its hours next open", () => {
    const night = rule({ k: "hours", from: 23, to: 7, days: "every" });
    expect(evaluateUseWhen(night, facts({ now: at(19, 14) }))).toMatchObject({
      ok: false,
      until: at(19, 23).getTime(),
    });
    const weekends = rule({ k: "hours", from: 9, to: 17, days: "weekends" });
    expect(evaluateUseWhen(weekends, facts({ now: at(19, 10) }))).toMatchObject({
      ok: false,
      until: at(22, 9).getTime(),
    });
  });

  it("keeps an account only while more than N percent of its longest window is left", () => {
    const keep = rule({ k: "keep", pct: 40 });
    expect(evaluateUseWhen(keep, facts({ longestLeft: 41 })).ok).toBe(true);
    expect(evaluateUseWhen(keep, facts({ longestLeft: 40 })).ok).toBe(false);
    expect(evaluateUseWhen(keep, facts())).toEqual({
      ok: false,
      why: "keep 40% left: no reading",
      by: { k: "keep", pct: 40 },
      noReading: true,
    });
  });

  it("stops at N points used per stretch, counted from the stretch's first reading", () => {
    const night = rule(
      { k: "hours", from: 23, to: 7, days: "every" },
      { k: "stretch", points: 10 },
    );
    const start = stretchStart(night, at(20, 1));
    expect(start).toBe(at(19, 23).getTime());
    const baseline = { stretch: start as number, left: 80 };
    const read = (left: number) =>
      evaluateUseWhen(
        night,
        facts({ now: at(20, 1), longestLeft: left, stretchBaseline: baseline }),
      );
    expect(read(71).ok).toBe(true);
    expect(read(70)).toMatchObject({ ok: false, why: "10% used this stretch, at most 10" });
    // A baseline from another stretch counts nothing.
    expect(
      evaluateUseWhen(
        night,
        facts({
          now: at(20, 1),
          longestLeft: 10,
          stretchBaseline: { stretch: at(18, 23).getTime(), left: 80 },
        }),
      ).ok,
    ).toBe(true);
  });

  it("counts a stretch per day when the rule has no hours", () => {
    const daily = rule({ k: "stretch", points: 5 });
    const baseline = { stretch: at(19, 0).getTime(), left: 50 };
    expect(evaluateUseWhen(daily, facts({ longestLeft: 46, stretchBaseline: baseline })).ok).toBe(
      true,
    );
    expect(
      evaluateUseWhen(daily, facts({ longestLeft: 45, stretchBaseline: baseline })),
    ).toMatchObject({ ok: false, until: at(20, 0).getTime() });
  });

  it("stops at its agent cap, counting every agent given", () => {
    const cap = rule({ k: "agents", max: 3 });
    expect(evaluateUseWhen(cap, facts({ agents: 2 })).ok).toBe(true);
    expect(evaluateUseWhen(cap, facts({ agents: 3 }))).toEqual({
      ok: false,
      why: "at most 3 agents at once",
      by: { k: "agents", max: 3 },
    });
  });

  it("serves only when nobody has been at the computers for M minutes", () => {
    const away = rule({ k: "away", minutes: 20 });
    expect(evaluateUseWhen(away, facts({ hereNow: true })).ok).toBe(false);
    expect(evaluateUseWhen(away, facts({ lastHereAt: at(19, 13, 50).getTime() }))).toMatchObject({
      ok: false,
      until: at(19, 14, 10).getTime(),
    });
    expect(evaluateUseWhen(away, facts({ lastHereAt: at(19, 13, 30).getTime() })).ok).toBe(true);
    expect(evaluateUseWhen(away, facts()).ok).toBe(true);
  });

  it("serves only crew work, or only the first mate", () => {
    expect(evaluateUseWhen(rule({ k: "only", who: "crew" }), facts()).ok).toBe(true);
    expect(evaluateUseWhen(rule({ k: "only", who: "crew" }), facts({ kind: "firstmate" })).ok).toBe(
      false,
    );
    expect(
      evaluateUseWhen(rule({ k: "only", who: "firstmate" }), facts({ kind: "firstmate" })).ok,
    ).toBe(true);
  });

  it("requires every condition, naming the first that fails", () => {
    const both = rule({ k: "keep", pct: 40 }, { k: "only", who: "firstmate" });
    expect(evaluateUseWhen(both, facts({ longestLeft: 90 }))).toEqual({
      ok: false,
      why: "only the first mate",
      by: { k: "only", who: "firstmate" },
    });
  });

  it("serves an Only when I say account only while preferred, and only crew work prefers", () => {
    const say: AccountUseWhen = { use: "say", when: [{ k: "agents", max: 1 }] };
    expect(evaluateUseWhen(say, facts())).toEqual({
      ok: false,
      why: "only when you say",
      by: "say",
    });
    expect(evaluateUseWhen(say, facts({ preferred: true })).ok).toBe(true);
    expect(evaluateUseWhen(say, facts({ preferred: true, kind: "firstmate" })).ok).toBe(false);
    // Its agent cap holds even while preferred.
    expect(evaluateUseWhen(say, facts({ preferred: true, agents: 1 })).ok).toBe(false);
  });

  it("lets a Prefer pass every condition but the agent cap", () => {
    const strict = rule(
      { k: "hours", from: 23, to: 7, days: "every" },
      { k: "keep", pct: 90 },
      { k: "away", minutes: 60 },
      { k: "agents", max: 2 },
    );
    expect(
      evaluateUseWhen(strict, facts({ preferred: true, longestLeft: 10, hereNow: true })).ok,
    ).toBe(true);
    expect(evaluateUseWhen(strict, facts({ preferred: true, agents: 2 })).ok).toBe(false);
  });
});

describe("the condition that holds an account", () => {
  // FORK-223 part rules-settings: a row's tag and Why this account name the
  // condition that skipped it, so the verdict carries it.
  it("names the condition, what it read and when it opens", () => {
    const night = rule(
      { k: "hours", from: 23, to: 7, days: "every" },
      { k: "stretch", points: 10 },
    );
    const hours = evaluateUseWhen(night, facts({ now: at(19, 14) }));
    expect(hours).toMatchObject({ ok: false, by: { k: "hours", from: 23, to: 7 } });
    expect(hours.ok === false && hours.until).toBe(at(19, 23).getTime());
    const baseline = { stretch: at(19, 23).getTime(), left: 80 };
    expect(
      evaluateUseWhen(night, facts({ now: at(20, 1), longestLeft: 68, stretchBaseline: baseline })),
    ).toMatchObject({ ok: false, by: { k: "stretch", points: 10 }, used: 12 });
    expect(evaluateUseWhen(rule({ k: "agents", max: 3 }), facts({ agents: 3 }))).toMatchObject({
      ok: false,
      by: { k: "agents", max: 3 },
    });
    expect(evaluateUseWhen({ use: "say", when: [] }, facts())).toMatchObject({
      ok: false,
      by: "say",
    });
  });
});

describe("Use when saved values", () => {
  it("refuses a condition the engine does not read, and an agent cap past the most", () => {
    expect(
      accountUseWhenSchema.safeParse({ use: "rules", when: [{ k: "agents", max: 21 }] }).success,
    ).toBe(false);
    expect(
      accountUseWhenSchema.safeParse({ use: "rules", when: [{ k: "moon", phase: 1 }] }).success,
    ).toBe(false);
    expect(
      accountUseWhenSchema.safeParse({
        use: "rules",
        when: [
          { k: "hours", from: 23, to: 7, days: "every" },
          { k: "keep", pct: 40 },
        ],
      }).success,
    ).toBe(true);
  });

  it("reads the longest window's share and a preference's end", () => {
    expect(
      longestWindowLeft([
        { percentRemaining: 10, windowSeconds: 18_000 },
        { percentRemaining: 70, windowSeconds: 604_800 },
      ]),
    ).toBe(70);
    expect(longestWindowLeft([])).toBeUndefined();
    expect(preferHolds(undefined, 5)).toBe(true);
    expect(preferHolds(10, 9)).toBe(true);
    expect(preferHolds(10, 10)).toBe(false);
  });
});
