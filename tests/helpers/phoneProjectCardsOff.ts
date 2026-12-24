import { openDatabase } from "@core/storage/db";
import { SettingsStore } from "@core/storage/settingsStore";

/**
 * The Project cards switch ships on, and a computer serves the Projects panel to a phone as one of the app's own
 * panels while it lists a project with open work (docs/project-cards.md). The phone parts count only the panels their
 * own steps open, as for the Cursorless cheatsheet (`seedCheatsheetOff`), so the test home saves the switch off before
 * its core boots, through the store the core reads it from, which records no task.
 */
export function seedProjectCardsOff(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    new SettingsStore(db).setProjectCards({ enabled: false });
  } finally {
    db.close();
  }
}
