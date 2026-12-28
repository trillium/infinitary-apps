import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { type AppDatabase, DATABASE_VERSION, openDatabase } from "../../src/core/storage/db";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { scratchDir } from "../helpers/scratchDirs";

/** A setting that ships on, which a launch saves off before the app starts. */
export type SettingOff = {
  /** Names the scratch folder the saved database is read from. */
  name: string;
  /** Whether the home already holds the setting's own row, which the journey chose. */
  saved: (db: AppDatabase) => boolean;
  /** Saves the setting off through the store that writes it. */
  saveOff: (settings: SettingsStore) => void;
};

/**
 * Saves a setting off in a journey's home before the app starts
 * (tests/e2e/hatsOff.ts, tests/e2e/fork_anonOff.ts). Writing it into the home's
 * settings files no task: the app's own settings request records the
 * captain's change as a finished task, and journeys count the board's rows.
 *
 * @journey-area src/core/storage/settingsStore.ts
 *
 * - "seeded": the row is saved off.
 * - "kept": the home already holds the row, which the journey chose.
 * - "ask": the home was seeded at another schema, which opening would migrate;
 *   the launch turns the setting off through the app instead.
 */
export function seedSettingOff(
  userDataDir: string,
  setting: SettingOff,
  open: typeof openDatabase = openDatabase,
): "seeded" | "kept" | "ask" {
  const file = join(userDataDir, "firstmate.db");
  if (existsSync(file)) {
    // Opening a write-ahead database read-only still leaves an empty -wal file
    // beside it, which a view's "no record of its own" check reads as a record
    // (view.spec.ts), so the look reads a copy.
    const copy = join(scratchDir(`infinitary-${setting.name}-peek-`), "firstmate.db");
    copyFileSync(file, copy);
    if (existsSync(`${file}-wal`)) copyFileSync(`${file}-wal`, `${copy}-wal`);
    const peek = new Database(copy, { readonly: true });
    let current: boolean;
    let saved = false;
    try {
      const done = peek.prepare("SELECT COUNT(*) AS n FROM schema_migrations").get() as {
        n: number;
      };
      current = done.n === DATABASE_VERSION;
      saved = current && setting.saved(peek);
    } catch {
      current = false;
    } finally {
      peek.close();
    }
    if (!current) return "ask";
    // A first mate may already run on this folder, so a row that is there is
    // read, never opened for writing (docs/e2e-contracts.md, "One writer once
    // the app runs"). A journey that starts one saves the row before it does.
    if (saved) return "kept";
  }
  const db = open(userDataDir);
  try {
    if (setting.saved(db)) return "kept";
    setting.saveOff(new SettingsStore(db));
    return "seeded";
  } finally {
    db.close();
  }
}
