import { lstat, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import {
  type AppDatabase,
  assertSavedDataCompatible,
  openCheckedDatabase,
  readDatabaseSnapshot,
} from "@core/storage/db";
import {
  KNOWLEDGE_DB_FILE,
  KnowledgeStore,
  KnowledgeUnavailableError,
} from "@core/storage/knowledgeStore";
import { UnsupportedSavedDataError } from "@core/storage/savedDataCompatibility";

/**
 * The data rehearsal (docs/rebuild.md, "The data rehearsal"): started as
 * `<app> status --fork-rehearse-data <folder>`, this build opens and migrates
 * a private copy of the record that `scripts/fork_data-rehearsal.sh` made,
 * and says in one JSON line what it did. The fork's switch runs it before it
 * stops anything, so a build that cannot open or migrate the record is
 * refused while the running build still serves.
 *
 * It is the open alone, never a start: the record names real project
 * folders, working copies and sign-ins, so a core started on a copy would act
 * on them. Nothing here builds a service, takes a folder's lock or reads an
 * account, and Electron never becomes ready.
 *
 * It rides `status` because that word already runs from the Mac app's
 * background file and, in a build from before this file, answers with its
 * usage and ends; any other first word would open that build's window.
 */

/** The word after `status` (`runStatusCommand` in ./runStatus.ts reads the same word). */
export const REHEARSE_DATA_FLAG = "--fork-rehearse-data";

/** The file the script writes into the copy it made: only a folder that holds it is opened. */
export const REHEARSAL_MARK = "fork-data-rehearsal.json";

const DATABASE_FILE = "firstmate.db";
const KNOWLEDGE_FOLDER = "knowledge";
const SIDECARS = ["", "-wal", "-shm"] as const;

/** All a rehearsal copy may hold; the real data folder holds far more, so it is never taken for one. */
const COPY_FILES: ReadonlySet<string> = new Set([
  ...SIDECARS.map((suffix) => `${DATABASE_FILE}${suffix}`),
  "saved-data-format.json",
  REHEARSAL_MARK,
]);
const KNOWLEDGE_FILES: ReadonlySet<string> = new Set(
  SIDECARS.map((suffix) => `${KNOWLEDGE_DB_FILE}${suffix}`),
);

/** Where a rehearsal ended when it failed: the folder's own check, then each part of the open in order. */
export type RehearsalStep = "copy" | "format" | "history" | "database" | "knowledge";

export type Rehearsal =
  | {
      rehearsal: "passed";
      /** The newest database migration the copy recorded before and after this build opened it. */
      databaseFrom: number;
      databaseTo: number;
      /** Left out when the copy holds no knowledge collection. */
      knowledgeFrom?: number;
      knowledgeTo?: number;
      ms: number;
    }
  | { rehearsal: "failed"; step: RehearsalStep; detail: string; ms: number };

const detailOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function newestMigration(db: AppDatabase): number {
  const history = db
    // i18n-exempt: SQL
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
    .get();
  if (!history) return 0;
  // i18n-exempt: SQL
  const row = db
    .prepare("SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations")
    .get();
  return Number((row as { version: number }).version);
}

/**
 * A plain file with one name. A link would lead the open out of the copy, to
 * the real record at worst, and a second name could be the real record's own.
 */
async function plainFile(path: string): Promise<boolean> {
  const stat = await lstat(path);
  return stat.isFile() && stat.nlink === 1;
}

/**
 * Why `dir` is not a rehearsal copy, or the files it holds when it is one.
 * A copy holds the mark and nothing but the record's own files.
 */
async function copyFiles(dir: string, dataDir: string): Promise<Set<string> | string> {
  if (!(await lstat(dir)).isDirectory()) return "not-a-folder";
  const real = await realpath(dir);
  const home = await realpath(dataDir).catch(() => dataDir);
  if (real === home) return "is-the-data-folder";
  const held = new Set<string>();
  // In name order, so the same folder is always refused for the same entry.
  for (const name of (await readdir(dir)).sort()) {
    if (name === KNOWLEDGE_FOLDER) {
      if (!(await lstat(join(dir, name))).isDirectory()) return `not-a-folder:${name}`;
      for (const inner of (await readdir(join(dir, name))).sort()) {
        const path = `${name}/${inner}`;
        if (!KNOWLEDGE_FILES.has(inner)) return `holds:${path}`;
        if (!(await plainFile(join(dir, path)))) return `not-a-plain-file:${path}`;
        held.add(path);
      }
      continue;
    }
    if (!COPY_FILES.has(name)) return `holds:${name}`;
    if (!(await plainFile(join(dir, name)))) return `not-a-plain-file:${name}`;
    held.add(name);
  }
  return held.has(REHEARSAL_MARK) ? held : "no-mark";
}

/**
 * Opens and migrates the copy in `dir` as this build's start opens the
 * record: the saved-data check, the database with its migrations, then the
 * knowledge collection. `dataDir` is the data folder this start would open,
 * which is refused.
 */
export async function rehearseData(dir: string, dataDir: string): Promise<Rehearsal> {
  const started = Date.now();
  const failed = (step: RehearsalStep, detail: string): Rehearsal => ({
    rehearsal: "failed",
    step,
    detail,
    ms: Date.now() - started,
  });

  let held: Set<string> | string;
  try {
    held = await copyFiles(dir, dataDir);
  } catch (error) {
    return failed("copy", detailOf(error));
  }
  if (typeof held === "string") return failed("copy", held);

  try {
    assertSavedDataCompatible(dir);
  } catch (error) {
    if (error instanceof UnsupportedSavedDataError && error.reason === "persisted-format")
      return failed("format", error.reason);
    return failed("history", detailOf(error));
  }

  let databaseFrom = 0;
  let databaseTo = 0;
  try {
    if (held.has(DATABASE_FILE))
      databaseFrom = readDatabaseSnapshot(join(dir, DATABASE_FILE), newestMigration);
    // As the start opens it (`openDatabaseForStart`): the optional indexes are built after a start.
    const db = openCheckedDatabase(dir, undefined, { deferQueryIndexes: true });
    try {
      databaseTo = newestMigration(db);
    } finally {
      db.close();
    }
  } catch (error) {
    return failed("database", detailOf(error));
  }

  const passed = { rehearsal: "passed" as const, databaseFrom, databaseTo };
  const knowledgeFile = `${KNOWLEDGE_FOLDER}/${KNOWLEDGE_DB_FILE}`;
  if (!held.has(knowledgeFile)) return { ...passed, ms: Date.now() - started };
  try {
    const knowledgeFrom = readDatabaseSnapshot(join(dir, knowledgeFile), newestMigration);
    const store = KnowledgeStore.open(join(dir, KNOWLEDGE_FOLDER));
    try {
      const knowledgeTo = newestMigration(store.connection());
      return { ...passed, knowledgeFrom, knowledgeTo, ms: Date.now() - started };
    } finally {
      store.close();
    }
  } catch (error) {
    return failed(
      "knowledge",
      error instanceof KnowledgeUnavailableError ? error.reason : detailOf(error),
    );
  }
}

/** `status --fork-rehearse-data <folder>`: one JSON line on standard output, and 0 only when it passed. */
export async function rehearseDataCommand(
  args: readonly string[],
  dataDir: string,
): Promise<{ code: number; out: string; error: string }> {
  const dir = args[0];
  if (args.length !== 1 || !dir) {
    // i18n-exempt: a developer's command line, read by the fork's switch script and never shown in the app
    return { code: 2, out: "", error: `Usage: infinitary status ${REHEARSE_DATA_FLAG} <folder>\n` };
  }
  const result = await rehearseData(dir, dataDir);
  return {
    code: result.rehearsal === "passed" ? 0 : 1,
    out: `${JSON.stringify(result)}\n`,
    error: "",
  };
}
