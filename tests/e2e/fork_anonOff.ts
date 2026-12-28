import { openDatabase } from "../../src/core/storage/db";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { seedSettingOff } from "./fork_settingOff";

/**
 * Anon mode ships on, and it draws account names, addresses and people's
 * names as stand-ins, so a journey reading the names it seeded would read
 * "Account 1" or "•••". A launch saves the row off before the app starts
 * (tests/e2e/fork_settingOff.ts), and a journey about anon mode names `anon: true`.
 *
 * @journey-area src/core/storage/settingsStore.ts
 */
export function seedAnonOff(
  userDataDir: string,
  open: typeof openDatabase = openDatabase,
): "seeded" | "kept" | "ask" {
  return seedSettingOff(
    userDataDir,
    {
      name: "anon",
      saved: (db) => !new SettingsStore(db).anonMode(),
      saveOff: (settings) => settings.setAnonMode(false),
    },
    open,
  );
}
