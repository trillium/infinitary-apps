import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { recordNewerMigration } from "../../../tests/helpers/database";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import {
  assertSavedDataCompatible,
  DATABASE_VERSION,
  openDatabase,
  readDatabaseSnapshot,
} from "./db";
import { KnowledgeStore } from "./knowledgeStore";
import { recordPersistedFormat } from "./savedDataCompatibility";
import {
  formatChangeDue,
  keepRecordBeforeSourceRun,
  SOURCE_RUN_COPY_DIR,
  SOURCE_RUN_RECORD_FILES,
} from "./sourceRunCopy";
import { SavedDataCopyError } from "./temporaryFolder";

/** A data folder the installed app left: its record with one task in it. */
function installedFolder(): string {
  const dir = scratchDir("infinitary-source-copy-");
  const db = openDatabase(dir);
  seedTask(new TaskService({ db, strict: true }), {
    id: "kept-task",
    title: "Write the release notes",
    status: "completed",
  });
  db.close();
  return dir;
}

describe("the copy a run from source keeps before it opens the person's record", () => {
  // INF-5635's plan, piece 1: before pnpm dev first opens the installed app's
  // folder, it keeps a copy of the saved record to go back to.
  it("keeps the record as it stood, and no new copy while this build changes nothing in how it is saved", () => {
    const dir = installedFolder();
    const kept = keepRecordBeforeSourceRun(dir, copyFileSync);
    expect(kept).toBe(join(dir, SOURCE_RUN_COPY_DIR));
    const copy = openDatabase(kept as string);
    try {
      expect(new TaskService({ db: copy, strict: true }).get("kept-task")?.title).toBe(
        "Write the release notes",
      );
    } finally {
      copy.close();
    }
    // A later start keeps no new copy over the first.
    expect(keepRecordBeforeSourceRun(dir, copyFileSync)).toBeNull();
  });

  it("copies again after a start that ended partway, keeping nothing it did not finish", () => {
    const dir = installedFolder();
    let copies = 0;
    expect(() =>
      keepRecordBeforeSourceRun(dir, (from, to) => {
        copies += 1;
        if (copies === 2) throw new Error("the disk filled up");
        copyFileSync(from, to);
      }),
    ).toThrow("the disk filled up");
    expect(existsSync(join(dir, SOURCE_RUN_COPY_DIR))).toBe(false);
    const kept = keepRecordBeforeSourceRun(dir, copyFileSync);
    expect(kept && readdirSync(kept)).toContain("firstmate.db");
    expect(readdirSync(dir)).not.toContain(`${SOURCE_RUN_COPY_DIR}.partial`);
  });

  it("keeps the knowledge collection's database and the format marker with the record", () => {
    const dir = installedFolder();
    recordPersistedFormat(dir);
    KnowledgeStore.open(join(dir, "knowledge")).close();
    const kept = keepRecordBeforeSourceRun(dir, copyFileSync) as string;
    expect(readdirSync(kept).sort()).toEqual([
      "firstmate.db",
      "knowledge",
      "saved-data-format.json",
    ]);
    expect(readdirSync(join(kept, "knowledge"))).toContain("knowledge.db");
  });

  // The review of piece 1 (F1): an empty first copy must not stand in for the
  // first real record a folder gets later.
  it("keeps nothing for a folder with no record yet, and keeps the first record it gets", () => {
    const dir = scratchDir("infinitary-source-copy-empty-");
    expect(keepRecordBeforeSourceRun(dir, copyFileSync)).toBeNull();
    expect(readdirSync(dir)).toEqual([]);
    const db = openDatabase(dir);
    seedTask(new TaskService({ db, strict: true }), {
      id: "later-task",
      title: "Moved in later",
      status: "completed",
    });
    db.close();
    const kept = keepRecordBeforeSourceRun(dir, copyFileSync);
    expect(kept && readdirSync(kept)).toContain("firstmate.db");
  });

  // The captain's answer on the review of piece 1 (F2, before-format-change):
  // copy again before a newer version changes how the data is saved.
  it("keeps a fresh copy, replacing the older one, before a build that would migrate the record", () => {
    const dir = scratchDir("infinitary-source-copy-older-");
    // A record an installed build one migration behind this one left.
    openDatabase(dir, DATABASE_VERSION - 1).close();
    expect(formatChangeDue(dir)).toBe(true);
    const appliedIn = (folder: string) =>
      readDatabaseSnapshot(
        join(folder, "firstmate.db"),
        (db) =>
          (db.prepare("SELECT MAX(version) AS v FROM schema_migrations").get() as { v: number }).v,
      );
    const first = keepRecordBeforeSourceRun(dir, copyFileSync);
    expect(first && appliedIn(first)).toBe(DATABASE_VERSION - 1);
    // A start that quit before opening the record copies again over the first.
    expect(keepRecordBeforeSourceRun(dir, copyFileSync)).toBe(first);
    expect(readdirSync(dir).filter((name) => name.startsWith(SOURCE_RUN_COPY_DIR))).toEqual([
      SOURCE_RUN_COPY_DIR,
    ]);
    // Once this build opened and migrated it, the next start keeps no new copy,
    // and the kept one is still the record from just before the migration.
    openDatabase(dir).close();
    expect(formatChangeDue(dir)).toBe(false);
    expect(keepRecordBeforeSourceRun(dir, copyFileSync)).toBeNull();
    expect(appliedIn(join(dir, SOURCE_RUN_COPY_DIR))).toBe(DATABASE_VERSION - 1);
  });

  // INF-19546 point 2, for outside issue #2897: a record that could not be checked is not one with
  // nothing due, or the run would migrate it with no copy kept.
  it.runIf(process.getuid?.() !== 0)("stops when it cannot tell whether a change is due", () => {
    const dir = scratchDir("infinitary-source-copy-unread-");
    openDatabase(dir, DATABASE_VERSION - 1).close();
    // With no copy kept yet, the run copies before it asks whether a change is due.
    keepRecordBeforeSourceRun(dir, copyFileSync);
    chmodSync(join(dir, "firstmate.db"), 0o000);
    expect(() => keepRecordBeforeSourceRun(dir, copyFileSync)).toThrow(SavedDataCopyError);
    chmodSync(join(dir, "firstmate.db"), 0o600);
  });

  // A defect in the way back: a later run that ended without closing the
  // record leaves its write-ahead logs in the folder, and copying the kept
  // files back over them alone lets SQLite apply them to the older databases.
  it("goes back to the kept record after a later run left its logs, deleting them before copying back", () => {
    const dir = installedFolder();
    KnowledgeStore.open(join(dir, "knowledge")).close();
    keepRecordBeforeSourceRun(dir, copyFileSync);
    // A newer build migrates both databases and ends without closing them:
    // what it leaves is the folder as it stands while it holds them open.
    const left = scratchDir("infinitary-source-copy-left-");
    const record = openDatabase(dir);
    const knowledge = KnowledgeStore.open(join(dir, "knowledge"));
    try {
      for (const db of [record, knowledge.connection()]) {
        db.pragma("wal_autocheckpoint = 0");
        recordNewerMigration(db);
      }
      cpSync(dir, left, { recursive: true });
    } finally {
      knowledge.close();
      record.close();
    }
    expect(readdirSync(left)).toContain("firstmate.db-wal");
    expect(readdirSync(join(left, "knowledge"))).toContain("knowledge.db-wal");

    for (const file of SOURCE_RUN_RECORD_FILES) rmSync(join(left, file), { force: true });
    cpSync(join(left, SOURCE_RUN_COPY_DIR), left, { recursive: true });

    expect(() => assertSavedDataCompatible(left)).not.toThrow();
    const back = openDatabase(left);
    try {
      expect(new TaskService({ db: back, strict: true }).get("kept-task")?.title).toBe(
        "Write the release notes",
      );
    } finally {
      back.close();
    }
    expect(() => KnowledgeStore.open(join(left, "knowledge")).close()).not.toThrow();
  });

  // A defect in the way back: a folder whose installed app never recorded
  // knowledge or wrote a format marker keeps a copy without them, and a later
  // run that creates them would leave them behind in its newer format.
  it("goes back to a kept record that had no knowledge database or format marker, deleting the ones a later run made", () => {
    const dir = installedFolder();
    rmSync(join(dir, "saved-data-format.json"));
    keepRecordBeforeSourceRun(dir, copyFileSync);
    // A newer build opens the record, which writes the marker, and records its
    // first knowledge one knowledge migration past this build, then quits.
    const record = openDatabase(dir);
    recordNewerMigration(record);
    record.close();
    const knowledge = KnowledgeStore.open(join(dir, "knowledge"));
    recordNewerMigration(knowledge.connection());
    knowledge.close();
    expect(existsSync(join(dir, "saved-data-format.json"))).toBe(true);

    for (const file of SOURCE_RUN_RECORD_FILES) rmSync(join(dir, file), { force: true });
    cpSync(join(dir, SOURCE_RUN_COPY_DIR), dir, { recursive: true });

    expect(existsSync(join(dir, "saved-data-format.json"))).toBe(false);
    expect(readdirSync(join(dir, "knowledge"))).toEqual([]);
    expect(() => KnowledgeStore.open(join(dir, "knowledge")).close()).not.toThrow();
    expect(() => assertSavedDataCompatible(dir)).not.toThrow();
    const back = openDatabase(dir);
    try {
      expect(new TaskService({ db: back, strict: true }).get("kept-task")?.title).toBe(
        "Write the release notes",
      );
    } finally {
      back.close();
    }
  });

  // The review of the copy-again rule (NEW-A): a record nothing will migrate,
  // because it cannot be read, must not replace the last good copy.
  it("leaves the kept copy alone when the record cannot be read", () => {
    const dir = installedFolder();
    const kept = keepRecordBeforeSourceRun(dir, copyFileSync) as string;
    const good = readFileSync(join(kept, "firstmate.db"));
    writeFileSync(join(dir, "firstmate.db"), "not a database");
    rmSync(join(dir, "firstmate.db-wal"), { force: true });
    expect(formatChangeDue(dir)).toBe(false);
    expect(keepRecordBeforeSourceRun(dir, copyFileSync)).toBeNull();
    expect(readFileSync(join(kept, "firstmate.db")).equals(good)).toBe(true);
  });
});
