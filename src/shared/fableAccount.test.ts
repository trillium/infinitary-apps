import { describe, expect, it } from "vitest";
import {
  changeFableAccount,
  FABLE_WEEK_MS,
  fableAccountView,
  fableAllows,
  fableHolder,
  fableTick,
  fableWindowSpent,
  loginKey,
} from "./fableAccount";

// The captain's ask (FORK-918): one Claude account serves only Fable until it
// runs out of Fable, the other builds, only one account is used on Fable, and
// the two swap the next week.

const PLANS = "plans@example.com";
const BUILDS = "builds@example.com";
const LOGINS = [PLANS, BUILDS];
const MONDAY = Date.parse("2026-12-14T17:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

describe("which account serves which Claude model", () => {
  it("serves Fable only on the Fable login and every other model only on the others", () => {
    expect(fableAllows(PLANS, PLANS, "claude-fable-5-2", false)).toBe(true);
    expect(fableAllows(PLANS, BUILDS, "claude-fable-5-2", false)).toBe(false);
    expect(fableAllows(PLANS, BUILDS, "claude-sonnet-5-5", false)).toBe(true);
    expect(fableAllows(PLANS, PLANS, "claude-sonnet-5-5", false)).toBe(false);
  });

  it("lets the Fable login build once its own Fable allowance is spent, and keeps Fable there", () => {
    expect(fableAllows(PLANS, PLANS, "claude-sonnet-5-5", true)).toBe(true);
    expect(fableAllows(PLANS, BUILDS, "claude-fable-5-2", true)).toBe(false);
  });

  it("never treats an account whose login is unknown as the Fable login", () => {
    expect(fableAllows(PLANS, undefined, "claude-fable-5-2", false)).toBe(false);
    expect(fableAllows(PLANS, undefined, "claude-sonnet-5-5", false)).toBe(true);
  });

  it("reads Fable's own weekly window as spent only while its reset is ahead", () => {
    // `model:fable` is the id the usage response's Fable limit reads as (`parseClaudeUsage`).
    const fable = (percentRemaining: number, resetsAtMs?: number) => [
      { id: "seven_day", percentRemaining: 40, resetsAtMs: MONDAY + 3 * DAY },
      { id: "model:fable", percentRemaining, ...(resetsAtMs ? { resetsAtMs } : {}) },
    ];
    expect(fableWindowSpent(fable(0, MONDAY + DAY), MONDAY)).toBe(true);
    expect(fableWindowSpent(fable(0, MONDAY - DAY), MONDAY)).toBe(false);
    expect(fableWindowSpent(fable(12, MONDAY + DAY), MONDAY)).toBe(false);
    expect(
      fableWindowSpent(
        [{ id: "seven_day", percentRemaining: 0, resetsAtMs: MONDAY + DAY }],
        MONDAY,
      ),
    ).toBe(false);
  });
});

describe("when the rule holds", () => {
  it("holds with two logins or more and the chosen login among them", () => {
    expect(fableHolder({ on: true, login: PLANS, since: MONDAY }, LOGINS)).toBe(PLANS);
    expect(fableHolder({ on: true, login: PLANS, since: MONDAY }, [PLANS])).toBeUndefined();
    expect(fableHolder({ on: false, login: PLANS, since: MONDAY }, LOGINS)).toBeUndefined();
    expect(
      fableHolder({ on: true, login: "gone@example.com", since: MONDAY }, LOGINS),
    ).toBeUndefined();
  });

  it("counts one login signed in on two computers once", () => {
    const here = loginKey({ identity: "Plans@Example.com", label: "Personal" });
    const there = loginKey({ tokenLogin: "plans@example.com ", label: "Mac mini" });
    expect(here).toBe(PLANS);
    expect(there).toBe(PLANS);
    expect(fableHolder({ on: true, login: PLANS, since: MONDAY }, [PLANS, PLANS])).toBeUndefined();
  });
});

describe("the weekly swap", () => {
  const left: Record<string, number | undefined> = { [PLANS]: 20, [BUILDS]: 85 };
  const fableLeft = (login: string) => left[login];

  it("first gives Fable to the login with the most Fable allowance left", () => {
    expect(fableTick({ on: true }, LOGINS, MONDAY, fableLeft)).toEqual({
      next: { on: true, login: BUILDS, since: MONDAY },
      moved: "chosen",
    });
  });

  it("chooses by sorted login when no Fable allowance is read", () => {
    expect(fableTick({ on: true }, [PLANS, BUILDS], MONDAY, () => undefined)?.next.login).toBe(
      BUILDS,
    );
  });

  it("keeps the Fable login for the rest of its week", () => {
    const held = { on: true, login: PLANS, since: MONDAY };
    expect(fableTick(held, LOGINS, MONDAY + 6 * DAY, fableLeft)).toBeUndefined();
  });

  it("moves Fable to the other login after a week, keeping the swap's weekday and hour", () => {
    const held = { on: true, login: PLANS, since: MONDAY };
    expect(fableTick(held, LOGINS, MONDAY + 7 * DAY + 5 * 60_000, fableLeft)).toEqual({
      next: { on: true, login: BUILDS, since: MONDAY + FABLE_WEEK_MS },
      moved: "swapped",
    });
  });

  it("steps once for each week passed while nothing ran", () => {
    const held = { on: true, login: PLANS, since: MONDAY };
    expect(fableTick(held, LOGINS, MONDAY + 15 * DAY, fableLeft)?.next).toEqual({
      on: true,
      login: PLANS,
      since: MONDAY + 2 * FABLE_WEEK_MS,
    });
  });

  it("keeps an unheard Fable login's week, then chooses again at its end", () => {
    const held = { on: true, login: "gone@example.com", since: MONDAY };
    expect(fableTick(held, LOGINS, MONDAY + DAY, fableLeft)).toBeUndefined();
    expect(fableTick(held, LOGINS, MONDAY + 7 * DAY, fableLeft)).toEqual({
      next: { on: true, login: BUILDS, since: MONDAY + 7 * DAY },
      moved: "chosen",
    });
  });

  it("moves nothing while off or with one login", () => {
    expect(fableTick({ on: false }, LOGINS, MONDAY, fableLeft)).toBeUndefined();
    expect(fableTick({ on: true }, [PLANS], MONDAY, fableLeft)).toBeUndefined();
  });
});

describe("a change from Settings or the first mate", () => {
  it("gives Fable to a chosen login from now, so its week starts again", () => {
    const held = { on: true, login: PLANS, since: MONDAY };
    expect(changeFableAccount(held, { login: BUILDS }, LOGINS, MONDAY + 3 * DAY)).toEqual({
      on: true,
      login: BUILDS,
      since: MONDAY + 3 * DAY,
    });
  });

  it("swaps now to the next login, and turning it off keeps the chosen login", () => {
    const held = { on: true, login: BUILDS, since: MONDAY };
    expect(changeFableAccount(held, { swap: true }, LOGINS, MONDAY + DAY)).toEqual({
      on: true,
      login: PLANS,
      since: MONDAY + DAY,
    });
    expect(changeFableAccount(held, { on: false }, LOGINS, MONDAY + DAY)).toEqual({
      on: false,
      login: BUILDS,
      since: MONDAY,
    });
  });

  it("names the Fable login and when it moves next only while the rule holds", () => {
    expect(fableAccountView({ on: true, login: PLANS, since: MONDAY }, LOGINS)).toEqual({
      ok: true,
      on: true,
      holder: PLANS,
      nextSwapAt: MONDAY + 7 * DAY,
      logins: [BUILDS, PLANS],
    });
    expect(fableAccountView({ on: true, login: PLANS, since: MONDAY }, [PLANS])).toEqual({
      ok: true,
      on: true,
      logins: [PLANS],
    });
  });
});
