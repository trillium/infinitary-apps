import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { DATABASE_VERSION, openDatabase } from "../../src/core/storage/db";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { scratchDir } from "../helpers/scratchDirs";

/**
 * Anon mode ships on, and it draws account names, addresses and people's
 * names as stand-ins, so a journey reading the names it seeded would read
 * "Account 1" or "•••". A launch saves the row off before the app starts,
 * as it saves the hats row off (tests/e2e/hatsOff.ts), and a journey about
 * anon mode names `anon: true`. Writing it into the home's settings files no
 * task, as the app's own settings request would.
 *
 * @journey-area src/core/storage/settingsStore.ts
 *
 * - "seeded": the row is saved off.
 * - "kept": the home already holds an anon mode row, which the journey chose.
 * - "ask": the home was seeded at another schema, which opening would migrate;
 *   the launch turns anon mode off through the app instead.
 */
export function seedAnonOff(
  userDataDir: string,
  open: typeof openDatabase = openDatabase,
): "seeded" | "kept" | "ask" {
  const file = join(userDataDir, "firstmate.db");
  if (existsSync(file)) {
    // A read-only open of a write-ahead database leaves an empty -wal file
    // beside it, which a view's "no record of its own" check reads as a
    // record (view.spec.ts), so the look reads a copy.
    const copy = join(scratchDir("infinitary-anon-peek-"), "firstmate.db");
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
      saved = current && peek.prepare(SAVED).get() !== undefined;
    } catch {
      current = false;
    } finally {
      peek.close();
    }
    if (!current) return "ask";
    // A first mate may already run on this folder, so a row that is there is
    // read, never opened for writing (docs/e2e-contracts.md, "One writer once
    // the app runs").
    if (saved) return "kept";
  }
  const db = open(userDataDir);
  try {
    if (db.prepare(SAVED).get() !== undefined) return "kept";
    new SettingsStore(db).setAnonMode(false);
    return "seeded";
  } finally {
    db.close();
  }
}

const SAVED = "SELECT 1 FROM settings WHERE key = 'anon-mode'";
