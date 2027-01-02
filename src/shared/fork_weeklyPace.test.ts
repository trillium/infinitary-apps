import { describe, expect, it } from "vitest";
import type { AccountUseWhen } from "./accountUseWhen";
import {
  allowanceExpiring,
  countedLogins,
  type PaceAccount,
  pacingBegins,
  pooledPace,
  ruleNeverRations,
} from "./fork_weeklyPace";
import type { QuotaWindowView } from "./quota";

const HOUR = 3_600_000;
const WEEK = 168 * HOUR;
/** The Dec 7 allowance week of 2026: it reset on Dec 14, 11 AM Pacific. */
const START = 1_796_670_000_000;

function week(percentRemaining: number, resetsAtMs = START + WEEK): QuotaWindowView {
  return { id: "seven_day", label: "weekly", percentRemaining, resetsAtMs, windowSeconds: 604_800 };
}

/**
 * Intent: the approved pacing plan, "Test with the real readings of Dec 7 to
 * 21, 2026". Each row is the points used by that hour of the week across the
 * captain's two logins (100 points is one login's week), from the recorded
 * record behind that plan.
 */
describe("the recorded weeks of Dec 7 to 21, 2026", () => {
  const paceAt = (hour: number, points: number) =>
    pooledPace(
      [
        { login: "a", week: week(100 - points / 2) },
        { login: "b", week: week(100 - points / 2) },
      ],
      START + hour * HOUR,
    );

  it.each([
    ["Dec 7 week, quiet at hour 48", 48, 20.1, false],
    ["Dec 7 week, ahead by hour 60", 60, 82.2, true],
    ["Dec 7 week, ahead at hour 108 as the week ran out", 108, 196, true],
    ["Dec 14 week, ahead at hour 24", 24, 46.9, true],
    ["Dec 14 week, back under the line at hour 72", 72, 79.6, false],
    ["Dec 14 week, ahead at hour 120 before it ran out", 120, 189.8, true],
  ])("%s", (_name, hour, points, ahead) => {
    expect(paceAt(hour, points)?.ahead).toBe(ahead);
  });
});

/** Intent: the approved plan card, "If a reading is missing or old, nothing is held." */
describe("pooledPace", () => {
  const now = START + 84 * HOUR;

  it("says nothing while any counted login has no current reading", () => {
    expect(pooledPace([{ login: "a", week: week(5) }, { login: "b" }], now)).toBeUndefined();
    expect(pooledPace([], now)).toBeUndefined();
  });

  it("is the mean of the logins, ahead only past a point over the week gone", () => {
    const logins = [
      { login: "a", week: week(20) },
      { login: "b", week: week(80) },
    ];
    expect(pooledPace(logins, now)).toMatchObject({
      usedPercent: 50,
      gonePercent: 50,
      ahead: false,
    });
    expect(pooledPace([{ login: "a", week: week(48) }], now)?.ahead).toBe(true);
    expect(pooledPace([{ login: "a", week: week(49.5) }], now)?.ahead).toBe(false);
  });
});

/**
 * Intent: the first mate's ruling on this part, "read each login's rule at run
 * time and count only logins whose rule never rations them".
 */
describe("countedLogins", () => {
  const row = (login: string, rule?: AccountUseWhen, left = 50): PaceAccount => ({
    login,
    rule,
    week: week(left),
  });
  const counted = (rows: PaceAccount[]) => countedLogins(rows).map((l) => l.login);

  it("keeps a login whose rule only caps agents or names crew work", () => {
    expect(
      counted([
        row("plain"),
        row("capped", { use: "rules", when: [{ k: "agents", max: 1 }] }),
        row("crew", { use: "rules", when: [{ k: "only", who: "crew" }] }),
      ]),
    ).toEqual(["plain", "capped", "crew"]);
  });

  it.each<[string, AccountUseWhen]>([
    ["only when the captain says", { use: "say", when: [] }],
    ["a share kept back", { use: "rules", when: [{ k: "keep", pct: 30 }] }],
    ["certain hours", { use: "rules", when: [{ k: "hours", from: 9, to: 17, days: "every" }] }],
    ["the first mate only", { use: "rules", when: [{ k: "only", who: "firstmate" }] }],
  ])("leaves out a login with %s", (_name, rule) => {
    expect(counted([row("held", rule)])).toEqual([]);
    expect(ruleNeverRations(rule)).toBe(false);
  });

  it("counts one login once across computers, with its newest reading", () => {
    const rows = [
      { ...row("a", { use: "say", when: [] }, 90), measuredAt: 1 },
      { ...row("a", undefined, 10), measuredAt: 2 },
    ];
    expect(countedLogins(rows)).toEqual([{ login: "a", week: week(10), measuredAt: 2 }]);
  });

  it("leaves out a login that any computer rations by a share", () => {
    expect(counted([row("a"), row("a", { use: "rules", when: [{ k: "keep", pct: 30 }] })])).toEqual(
      [],
    );
  });
});

/**
 * Intent: the approved plan, "in the last 48 hours before the reset they also
 * start when the other work's 48-hour rate would leave allowance unused".
 */
describe("allowanceExpiring", () => {
  const login = (left: number) => [{ login: "a", week: week(left) }];
  /** 24 hours of readings at one point an hour. */
  const samples = (now: number) => [
    { at: now - 24 * HOUR, used: { a: 30 } },
    { at: now, used: { a: 54 } },
  ];

  it("releases when more is left than that rate would use before the reset", () => {
    const now = START + 144 * HOUR;
    expect(allowanceExpiring(login(46), samples(now), now)).toBe(true);
    expect(allowanceExpiring(login(20), samples(now), now)).toBe(false);
  });

  it("releases nothing earlier than 48 hours before the reset", () => {
    const now = START + 100 * HOUR;
    expect(allowanceExpiring(login(90), samples(now), now)).toBe(false);
  });
});

/** Intent: the task, "starting pacing at the first reset after install", not before Dec 28, 2026. */
describe("pacingBegins", () => {
  const dec21 = Date.UTC(2026, 11, 21, 19);
  const dec28 = Date.UTC(2026, 11, 28, 19);

  it("waits for the Dec 28 reset when installed before it", () => {
    const logins = [{ login: "a", week: week(50, dec21) }];
    expect(pacingBegins(logins, Date.UTC(2026, 11, 18))).toBe(dec28);
  });

  it("takes the first reset after a later install", () => {
    const jan4 = Date.UTC(2027, 0, 4, 19);
    expect(pacingBegins([{ login: "a", week: week(50, jan4) }], Date.UTC(2026, 11, 30))).toBe(jan4);
  });
});
