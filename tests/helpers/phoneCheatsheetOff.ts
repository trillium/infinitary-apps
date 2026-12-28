import { openDatabase } from "@core/storage/db";
import { SettingsStore } from "@core/storage/settingsStore";

/**
 * The Cursorless cheatsheet panel ships on, and a computer serves it to a phone as one of the app's own panels once its
 * panel library is built (docs/hats.md, "The cheatsheet"). The phone parts count only the panels their own steps open:
 * the panels part waits for the Panels tab to leave once its fixture panel goes, the project-filter part waits for it
 * to leave once its panels are set to another project (the Cursorless panel is set to none), and the store pictures
 * show only the running club's panel. So the test home saves the switch off before its core boots, through the store
 * the core reads it from, which records no task.
 */
export function seedCheatsheetOff(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    new SettingsStore(db).setCursorlessCheatsheet({ enabled: false });
  } finally {
    db.close();
  }
}
