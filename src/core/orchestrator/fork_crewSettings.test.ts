import { afterEach, describe, expect, it } from "vitest";
import { keepConversationsWhen, keepsConversations } from "../claude/fork_keptSwitch";
import { openInMemoryDatabase } from "../storage/db";
import { setUpdateKeepsCrew } from "../storage/fork_updateKeepsCrew";
import { SettingsStore } from "../storage/settingsStore";
import { forkCrewSettings } from "./fork_crewSettings";

/**
 * The task's goal: a kept conversation sits "behind the new fork setting
 * Update without stopping the crew (on by default; off keeps today's
 * renewal)". A crewmate's session reads that switch through a reader the home
 * binds as its supervisor's options are built; this file holds the binding.
 */
describe("the fork's crew switches read from Settings", () => {
  afterEach(() => keepConversationsWhen(() => false));

  it("binds the reader a session asks to the saved switch, read at each ask", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    keepConversationsWhen(() => false);
    expect(keepsConversations()).toBe(false);
    forkCrewSettings(settings);
    expect(keepsConversations()).toBe(true);
    setUpdateKeepsCrew(settings, false);
    expect(keepsConversations()).toBe(false);
    setUpdateKeepsCrew(settings, true);
    expect(keepsConversations()).toBe(true);
  });

  it("answers the app finishing what a crewmate declared from the saved look, on unless turned off", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    const { crewFinishesDeclared } = forkCrewSettings(settings);
    expect(crewFinishesDeclared()).toBe(true);
    settings.setAppearance({ ...settings.getAppearance(), crewFinishesDeclared: false });
    expect(crewFinishesDeclared()).toBe(false);
  });
});
