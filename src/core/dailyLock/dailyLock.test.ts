import { rmSync } from "node:fs";
import type { DailyLockState } from "@shared/dailyLock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import { createDailyLock } from "./dailyLock";

// FORK-1661's approved plan: a new day starts at 4:00 AM in the home's time zone, so a late
// night stays open and the lock is back before the morning's work.
describe("the daily lock's day", () => {
  let userDataDir: string;
  let db: ReturnType<typeof openDatabase>;
  let settings: SettingsStore;
  let at: number;
  let pushed: DailyLockState[];

  beforeEach(() => {
    at = Date.parse("2026-12-24T16:10:00Z");
    userDataDir = scratchDir("infinitary-daily-lock-");
    db = openDatabase(userDataDir);
    settings = new SettingsStore(db);
    pushed = [];
  });
  afterEach(() => {
    db.close();
    rmSync(userDataDir, { recursive: true, force: true });
  });

  const lock = () =>
    createDailyLock({
      settings,
      now: () => at,
      changed: (state) => pushed.push(state),
      zone: () => "America/Los_Angeles",
    });
  const row = (key: string) => db.prepare("SELECT value FROM settings WHERE key = ?").get(key);

  it("keeps a confirmation past midnight and locks again at 4:00 AM Pacific", () => {
    const home = lock();
    // Thu, Dec 24 2026, 8:10 AM Pacific.
    at = Date.parse("2026-12-24T16:10:00Z");
    expect(home.get()).toEqual({
      on: true,
      locked: true,
      confirmed: false,
      day: "2026-12-24",
      nextChangeAt: Date.parse("2026-12-25T12:00:00Z"),
    });
    expect(home.confirm().locked).toBe(false);
    // Fri, Dec 25, 3:59 AM Pacific.
    at = Date.parse("2026-12-25T11:59:00Z");
    home.tick();
    expect(home.get()).toMatchObject({ locked: false, day: "2026-12-24" });
    expect(pushed).toHaveLength(1);
    // 4:00 AM.
    at = Date.parse("2026-12-25T12:00:00Z");
    home.tick();
    expect(pushed.at(-1)).toMatchObject({ locked: true, day: "2026-12-25" });
    expect(pushed).toHaveLength(2);
  });

  it("still pushes the new day when a screen reads it before the home looks", () => {
    // Thu, Dec 24 2026, 3:59 AM Pacific.
    at = Date.parse("2026-12-24T11:59:00Z");
    const home = lock();
    at = Date.parse("2026-12-24T12:00:00Z");
    expect(home.get().day).toBe("2026-12-24");
    home.tick();
    expect(pushed.map((state) => state.day)).toEqual(["2026-12-24"]);
  });

  it("starts the day at 4:00 on the morning the clocks spring forward", () => {
    const home = lock();
    // Sat, Mar 13 2027, 10:00 PM PST; the clocks jump at 2:00 AM.
    at = Date.parse("2027-03-14T06:00:00Z");
    expect(home.get()).toMatchObject({
      day: "2027-03-13",
      nextChangeAt: Date.parse("2027-03-14T11:00:00Z"),
    });
    at = Date.parse("2027-03-14T10:59:00Z");
    expect(home.get().day).toBe("2027-03-13");
    at = Date.parse("2027-03-14T11:00:00Z");
    expect(home.get()).toMatchObject({
      day: "2027-03-14",
      nextChangeAt: Date.parse("2027-03-15T11:00:00Z"),
    });
  });

  it("writes and pushes nothing for a second press, and keeps the switch's row only while off", () => {
    const home = lock();
    at = Date.parse("2026-12-24T16:10:00Z");
    home.confirm();
    home.confirm();
    expect(pushed).toHaveLength(1);
    expect(row("daily-lock")).toBeUndefined();
    expect(home.setOn(false)).toMatchObject({ on: false, locked: false, confirmed: true });
    expect(row("daily-lock")).toEqual({ value: "false" });
    home.setOn(true);
    expect(row("daily-lock")).toBeUndefined();
  });
});
