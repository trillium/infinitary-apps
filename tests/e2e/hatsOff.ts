import { openDatabase } from "../../src/core/storage/db";
import { DEFAULT_HATS } from "../../src/shared/hats";
import { seedSettingOff } from "./settingOff";

/**
 * Cursorless hats ship on, and a hat drawn over a journey's words moves its
 * pixels, so a launch saves the row off before the app starts
 * (tests/e2e/settingOff.ts).
 *
 * @journey-area src/core/storage/settingsStore.ts
 */
export function seedHatsOff(
  userDataDir: string,
  open: typeof openDatabase = openDatabase,
): "seeded" | "kept" | "ask" {
  return seedSettingOff(
    userDataDir,
    {
      name: "hats",
      saved: (db) => db.prepare("SELECT 1 FROM settings WHERE key = 'hats'").get() !== undefined,
      saveOff: (settings) => settings.setHats({ ...DEFAULT_HATS, enabled: false }),
    },
    open,
  );
}
