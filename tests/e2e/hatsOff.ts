import { existsSync } from "node:fs";
import { resetMarkPath } from "../../src/core/reset/mark";
import { openDatabase } from "../../src/core/storage/db";
import { DEFAULT_HATS } from "../../src/shared/hats";
import { seedSettingOff } from "./fork_settingOff";

/**
 * Cursorless hats ship on, and a hat drawn over a journey's words moves its
 * pixels, so a launch saves the row off before the app starts
 * (tests/e2e/fork_settingOff.ts).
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

/**
 * The daily lock ships on and would cover every journey's window (docs/daily-lock.md),
 * so a launch saves it off the same way; a journey about it names `dailyLock: true`.
 */
export function seedDailyLockOff(
  userDataDir: string,
  open: typeof openDatabase = openDatabase,
): "seeded" | "kept" | "ask" {
  // A start that finishes a reset wipes the folder, and a row saved before it with it.
  if (existsSync(resetMarkPath(userDataDir))) return "ask";
  return seedSettingOff(
    userDataDir,
    {
      name: "daily-lock",
      saved: (db) =>
        db.prepare("SELECT 1 FROM settings WHERE key = 'daily-lock'").get() !== undefined,
      saveOff: (settings) => settings.setDailyLockOn(false),
    },
    open,
  );
}
