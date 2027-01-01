import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "./db";
import { setUpdateKeepsCrew, UPDATE_KEEPS_CREW, updateKeepsCrew } from "./fork_updateKeepsCrew";
import { SettingsStore } from "./settingsStore";

/**
 * The task's goal: a kept conversation sits "behind the new fork setting
 * Update without stopping the crew (on by default; off keeps today's
 * renewal)". This file holds where that switch is saved and what a home that
 * never saved it reads.
 */
describe("the saved switch Update without stopping the crew", () => {
  it("reads on in a home that never saved it, and off and on again as it is set", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    expect(updateKeepsCrew(settings)).toBe(true);
    setUpdateKeepsCrew(settings, false);
    expect(updateKeepsCrew(settings)).toBe(false);
    setUpdateKeepsCrew(settings, true);
    expect(updateKeepsCrew(settings)).toBe(true);
  });

  it("saves under its own row of the settings table, which a reopened home reads", () => {
    const db = openInMemoryDatabase();
    setUpdateKeepsCrew(new SettingsStore(db), false);
    const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(UPDATE_KEEPS_CREW);
    expect(row).toEqual({ value: "false" });
    expect(updateKeepsCrew(new SettingsStore(db))).toBe(false);
  });
});
