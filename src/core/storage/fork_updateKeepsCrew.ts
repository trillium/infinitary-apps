import type { SettingsStore } from "./settingsStore";

/** The settings table's row for the switch "Update without stopping the crew" (Settings, General). */
export const UPDATE_KEEPS_CREW = "update-keeps-crew";

type Rows = Pick<SettingsStore, "prefixed">;

/**
 * Whether a Claude crewmate's conversation is kept when an update changes
 * what it would be served (docs/claude-client.md, "A conversation kept across
 * an update"): on unless it was turned off, so a home that never saved it
 * keeps conversations.
 */
export function updateKeepsCrew(settings: Rows): boolean {
  return settings.prefixed(UPDATE_KEEPS_CREW).get("") !== false;
}

export function setUpdateKeepsCrew(settings: Rows, enabled: boolean): void {
  settings.prefixed(UPDATE_KEEPS_CREW).set("", enabled);
}
