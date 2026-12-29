import { useShellStore } from "../app/store";

/**
 * Back from Settings: at a phone's width, from a section's page to the list
 * of sections, and from the list (or any wider layout) out of Settings
 * (docs/web-view.md, "A phone's width").
 */
export function settingsBack(): void {
  const shell = useShellStore.getState();
  if (shell.settingsPage) shell.setSettingsPage(false);
  else shell.setView("home");
}
