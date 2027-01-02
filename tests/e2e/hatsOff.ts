import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { resetMarkPath } from "../../src/core/reset/mark";
import { DATABASE_VERSION, openDatabase } from "../../src/core/storage/db";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { DEFAULT_HATS } from "../../src/shared/hats";
import { scratchDir } from "../helpers/scratchDirs";

/**
 * Cursorless hats ship on, and a hat drawn over a journey's words moves its
 * pixels, so a launch saves the row off before the app starts. Writing it into
 * the home's settings files no task: the app's own settings request records
 * the captain's change as a finished task, and journeys count the board's rows.
 *
 * @journey-area src/core/storage/settingsStore.ts
 *
 * - "seeded": the row is saved off.
 * - "kept": the home already holds a hats row, which the journey chose.
 * - "ask": the home was seeded at another schema, which opening would migrate;
 *   the launch turns the row off through the app instead.
 */
export function seedHatsOff(
  userDataDir: string,
  open: typeof openDatabase = openDatabase,
): "seeded" | "kept" | "ask" {
  return seedRowOff(
    userDataDir,
    "hats",
    (settings) => settings.setHats({ ...DEFAULT_HATS, enabled: false }),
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
  return seedRowOff(userDataDir, "daily-lock", (settings) => settings.setDailyLockOn(false), open);
}

/**
 * Write task keys with project names ships on, and journeys read and press keys by their
 * short codes (docs/task-keys.md), so a launch saves it off the same way; a journey about
 * named keys names `taskKeyNames: true`.
 */
export function seedTaskKeyNamesOff(
  userDataDir: string,
  open: typeof openDatabase = openDatabase,
): "seeded" | "kept" | "ask" {
  // A start that finishes a reset wipes the folder, and a row saved before it with it.
  if (existsSync(resetMarkPath(userDataDir))) return "ask";
  return seedRowOff(
    userDataDir,
    "task-key-names",
    (settings) => settings.setTaskKeyNames(false),
    open,
  );
}

/** Saves the settings row `key` with `write`, unless the home already holds one. */
function seedRowOff(
  userDataDir: string,
  key: "hats" | "daily-lock" | "task-key-names",
  write: (settings: SettingsStore) => void,
  open: typeof openDatabase,
): "seeded" | "kept" | "ask" {
  const file = join(userDataDir, "firstmate.db");
  if (existsSync(file)) {
    // Opening a write-ahead database read-only still leaves an empty -wal file
    // beside it, which a view's "no record of its own" check reads as a record
    // (view.spec.ts), so the look reads a copy.
    const copy = join(scratchDir("infinitary-hats-peek-"), "firstmate.db");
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
      saved =
        current && peek.prepare("SELECT 1 FROM settings WHERE key = ?").get(key) !== undefined;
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
    if (db.prepare("SELECT 1 FROM settings WHERE key = ?").get(key) !== undefined) return "kept";
    write(new SettingsStore(db));
    return "seeded";
  } finally {
    db.close();
  }
}
