import type { SettingsStore } from "./settingsStore";

/** The settings table's row for the switch "This build's version in About" (Settings, General). */
const ABOUT_BUILD_VERSION = "about-build-version";

type Rows = Pick<SettingsStore, "prefixed">;

/** Whether About Infinitary shows the build's full version (docs/alpha.md, "Fork versions"): on unless it was turned off. */
export function aboutBuildVersion(settings: Rows): boolean {
  return settings.prefixed(ABOUT_BUILD_VERSION).get("") !== false;
}

export function setAboutBuildVersion(settings: Rows, enabled: boolean): void {
  settings.prefixed(ABOUT_BUILD_VERSION).set("", enabled);
}
