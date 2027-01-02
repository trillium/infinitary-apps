import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "./db";
import { pageApprovals, setPageApprovals, UNATTENDED_PAGE_PRESS } from "./fork_pageApprovals";
import { SettingsStore } from "./settingsStore";

/**
 * The task's goal: a web view page's press asks the approving devices
 * "behind a Settings switch on by default". This file holds where that
 * switch is saved and what a home that never saved it reads.
 */
describe("the saved switch Ask your approving devices from a web view page", () => {
  it("reads on in a home that never saved it, and off and on again as it is set", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    expect(pageApprovals(settings)).toBe(true);
    setPageApprovals(settings, false);
    expect(pageApprovals(settings)).toBe(false);
    setPageApprovals(settings, true);
    expect(pageApprovals(settings)).toBe(true);
  });

  it("saves under its own row of the settings table, which a reopened home reads", () => {
    const db = openInMemoryDatabase();
    setPageApprovals(new SettingsStore(db), false);
    const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(UNATTENDED_PAGE_PRESS);
    expect(row).toEqual({ value: "false" });
    expect(pageApprovals(new SettingsStore(db))).toBe(false);
  });
});
