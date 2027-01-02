import type { SettingsStore } from "./settingsStore";

/**
 * The settings table's row for the switch "Ask your approving devices from a
 * web view page" (Settings, General), named for what on means: a page's press
 * counts as made with nobody at this computer's screen.
 */
export const UNATTENDED_PAGE_PRESS = "unattended-page-press";

type Rows = Pick<SettingsStore, "prefixed">;

/**
 * Whether a web view page's press that needs the person confirmed is left to
 * the approving devices (docs/web-view.md, "Asking your approving devices"):
 * on unless it was turned off, so a home that never saved it asks no prompt
 * on its own screen for a page.
 */
export function pageApprovals(settings: Rows): boolean {
  return settings.prefixed(UNATTENDED_PAGE_PRESS).get("") !== false;
}

export function setPageApprovals(settings: Rows, enabled: boolean): void {
  settings.prefixed(UNATTENDED_PAGE_PRESS).set("", enabled);
}
