import { createHash } from "node:crypto";
import {
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DATABASE_VERSION, openDatabase } from "@core/storage/db";
import { KNOWLEDGE_SCHEMA_VERSION, KnowledgeStore } from "@core/storage/knowledgeStore";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { recordNewerMigration } from "../../tests/helpers/database";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { REHEARSAL_MARK, REHEARSE_DATA_FLAG, rehearseData } from "./fork_rehearseData";
import { runStatusCommand } from "./runStatus";

// Intent (FORK-2153; the hot swap plan's step "Rehearse the data"): before the fork's switch stops
// anything, the new build's own code opens and migrates a private copy of the record, says what it
// did, and fails for a record it cannot open or migrate. It opens only a folder the switch's script
// marked as a copy, never the real data folder, and starts nothing but the open.

/** A record as a build left it, one migration behind this one unless said: its database, knowledge collection and format marker. */
function olderRecord(prefix: string, through = DATABASE_VERSION - 1): string {
  const dir = scratchDir(prefix);
  openDatabase(dir, through).close();
  KnowledgeStore.open(join(dir, "knowledge")).close();
  return dir;
}

/** That record as scripts/fork_data-rehearsal.sh hands it over: the record's files and the script's mark. */
function rehearsalCopy(through?: number): string {
  const dir = olderRecord("fork-rehearse-copy-", through);
  writeFileSync(join(dir, REHEARSAL_MARK), '{"madeAt":"2026-12-30T23:00:00Z"}\n');
  return dir;
}

/** The newest migration a database file records, read by SQLite itself. */
function recorded(path: string): number {
  const db = new Database(path, { readonly: true });
  try {
    const row = db.prepare("SELECT MAX(version) AS newest FROM schema_migrations").get();
    return (row as { newest: number }).newest;
  } finally {
    db.close();
  }
}

/** Every file under a folder with its content's hash, so "left as it was" is read, not assumed. */
function contents(dir: string, under = ""): Record<string, string> {
  const found: Record<string, string> = {};
  for (const name of readdirSync(join(dir, under)).sort()) {
    const path = join(under, name);
    if (statSync(join(dir, path)).isDirectory()) Object.assign(found, contents(dir, path));
    else
      found[path] = createHash("sha256")
        .update(readFileSync(join(dir, path)))
        .digest("hex");
  }
  return found;
}

/** The copy's files, less the sidecars SQLite makes and removes around an open. */
const filesIn = (dir: string) =>
  Object.keys(contents(dir)).filter((name) => !/-(wal|shm)$/.test(name));

const dataFolder = () => scratchDir("fork-rehearse-home-");

describe("the data rehearsal", () => {
  it("opens and migrates the copy, says where the database and the knowledge collection went, and makes nothing else", async () => {
    const copy = rehearsalCopy();

    const result = await rehearseData(copy, dataFolder());

    expect(result).toMatchObject({
      rehearsal: "passed",
      databaseFrom: DATABASE_VERSION - 1,
      databaseTo: DATABASE_VERSION,
      knowledgeFrom: KNOWLEDGE_SCHEMA_VERSION,
      knowledgeTo: KNOWLEDGE_SCHEMA_VERSION,
    });
    expect(recorded(join(copy, "firstmate.db"))).toBe(DATABASE_VERSION);
    // A start makes accounts, logs, locks and more in its folder; the rehearsal made none of them.
    expect(filesIn(copy)).toEqual([
      "firstmate.db",
      REHEARSAL_MARK,
      "knowledge/knowledge.db",
      "saved-data-format.json",
    ]);
  });

  it("fails at the history for a record a newer build already migrated, and leaves the copy as it was", async () => {
    const copy = rehearsalCopy(DATABASE_VERSION);
    const db = new Database(join(copy, "firstmate.db"));
    recordNewerMigration(db);
    db.close();
    const before = contents(copy);

    const result = await rehearseData(copy, dataFolder());

    expect(result).toMatchObject({ rehearsal: "failed", step: "history" });
    expect(contents(copy)).toEqual(before);
  });

  it("fails at the database, with SQLite's own words, when a migration cannot run on this record", async () => {
    const copy = rehearsalCopy();
    // Stands for a migration this record makes fail: the pending one cannot be recorded.
    const db = new Database(join(copy, "firstmate.db"));
    db.exec(
      "CREATE TRIGGER refuse_migration BEFORE INSERT ON schema_migrations BEGIN SELECT RAISE(ABORT, 'this record cannot take the migration'); END",
    );
    db.close();

    const result = await rehearseData(copy, dataFolder());

    expect(result).toMatchObject({
      rehearsal: "failed",
      step: "database",
      detail: "this record cannot take the migration",
    });
    expect(recorded(join(copy, "firstmate.db"))).toBe(DATABASE_VERSION - 1);
  });

  it("fails at the knowledge collection when a newer build already migrated it", async () => {
    const copy = rehearsalCopy();
    const db = new Database(join(copy, "knowledge", "knowledge.db"));
    db.prepare("INSERT INTO schema_migrations (version) VALUES (?)").run(
      KNOWLEDGE_SCHEMA_VERSION + 1,
    );
    db.close();

    const result = await rehearseData(copy, dataFolder());

    expect(result).toMatchObject({ rehearsal: "failed", step: "knowledge", detail: "newer" });
  });

  it("refuses the data folder itself, even with the mark in it, and leaves it as it was", async () => {
    const home = rehearsalCopy();
    const before = contents(home);

    const result = await rehearseData(home, home);

    expect(result).toMatchObject({
      rehearsal: "failed",
      step: "copy",
      detail: "is-the-data-folder",
    });
    expect(contents(home)).toEqual(before);
  });

  it("refuses a folder without the script's mark, and one that holds more than a record's files", async () => {
    const unmarked = olderRecord("fork-rehearse-unmarked-");
    const withAccounts = rehearsalCopy();
    mkdirSync(join(withAccounts, "accounts"));
    const before = [contents(unmarked), contents(withAccounts)];

    const results = [
      await rehearseData(unmarked, dataFolder()),
      await rehearseData(withAccounts, dataFolder()),
    ];

    expect(results).toMatchObject([
      { rehearsal: "failed", step: "copy", detail: "no-mark" },
      { rehearsal: "failed", step: "copy", detail: "holds:accounts" },
    ]);
    expect([contents(unmarked), contents(withAccounts)]).toEqual(before);
  });

  it("refuses a copy whose database is a link or a second name of another file, and leaves that file as it was", async () => {
    const real = olderRecord("fork-rehearse-real-");
    const before = contents(real);
    const linked = scratchDir("fork-rehearse-linked-");
    writeFileSync(join(linked, REHEARSAL_MARK), "{}\n");
    symlinkSync(join(real, "firstmate.db"), join(linked, "firstmate.db"));
    const named = scratchDir("fork-rehearse-named-");
    writeFileSync(join(named, REHEARSAL_MARK), "{}\n");
    linkSync(join(real, "firstmate.db"), join(named, "firstmate.db"));

    const results = [
      await rehearseData(linked, dataFolder()),
      await rehearseData(named, dataFolder()),
    ];

    expect(results).toMatchObject([
      { rehearsal: "failed", step: "copy", detail: "not-a-plain-file:firstmate.db" },
      { rehearsal: "failed", step: "copy", detail: "not-a-plain-file:firstmate.db" },
    ]);
    expect(contents(real)).toEqual(before);
    expect(recorded(join(real, "firstmate.db"))).toBe(DATABASE_VERSION - 1);
  });

  it("answers the status command with one JSON line and 0 for a pass, 1 for a failure", async () => {
    const good = rehearsalCopy();
    const unmarked = olderRecord("fork-rehearse-status-");

    const passed = await runStatusCommand([REHEARSE_DATA_FLAG, good], dataFolder());
    const failed = await runStatusCommand([REHEARSE_DATA_FLAG, unmarked], dataFolder());

    expect(passed).toMatchObject({ code: 0, error: "" });
    expect(passed.out.endsWith("\n")).toBe(true);
    expect(JSON.parse(passed.out)).toMatchObject({
      rehearsal: "passed",
      databaseTo: DATABASE_VERSION,
    });
    expect(failed).toMatchObject({ code: 1, error: "" });
    expect(JSON.parse(failed.out)).toMatchObject({ rehearsal: "failed", step: "copy" });
  });
});
