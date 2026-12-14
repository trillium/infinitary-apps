import { linkSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeHost, quotaFixture } from "../../../tests/helpers/bootedCore";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type Core, startCore } from "../index";
import { catalogRefreshesSettled } from "../pi/modelRuntime";
import { openDatabase } from "../storage/db";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * Intent: FORK-450's plan, "the Settings purge and reset delete the search
 * index". The purge request reaches the record process through the dispatcher,
 * and no word of the purged work stays in the file.
 */
let core: Core;
let dir: string;
const WORD = "quokka";

function indexFile(root: string): string | undefined {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      const found = indexFile(path);
      if (found) return found;
    } else if (entry.name === "record-search.db") return path;
  }
  return undefined;
}

function holdsWord(path: string): boolean {
  const db = new Database(path, { readonly: true });
  try {
    return (
      (
        db.prepare("SELECT COUNT(*) AS n FROM docs WHERE docs MATCH ?").get(`"${WORD}"`) as {
          n: number;
        }
      ).n > 0
    );
  } finally {
    db.close();
  }
}

beforeAll(async () => {
  dir = scratchDir("infinitary-search-purge-");
  quotaFixture("infinitary-search-purge-quota-");
  process.env.PI_OFFLINE = "1";
  const db = openDatabase(dir);
  seedTask(new TaskService({ db }), {
    id: "purge-me",
    title: "Tidy the ledger",
    status: "completed",
    goal: `Reconcile the ${WORD} ledger before the audit`,
  });
  db.close();
  core = await startCore(fakeHost(dir).host);
}, 90_000);

afterAll(async () => {
  core?.dispose();
  await catalogRefreshesSettled();
  delete process.env.INFINITARY_QUOTA_FIXTURE_DIR;
});

describe("the Settings purge", () => {
  it("deletes the search index, which holds no word of the purged work afterwards", async () => {
    await vi.waitFor(
      async () => expect((await core.services.search.read({ words: WORD })).rows).not.toEqual([]),
      { timeout: 30_000, interval: 500 },
    );
    const path = indexFile(dir);
    expect(path).toBeDefined();
    expect(holdsWord(path as string)).toBe(true);
    // A hard link keeps the old inode number taken, which a filesystem may otherwise hand to the file the purge creates next.
    const keep = `${path as string}.keep`;
    linkSync(path as string, keep);
    const before = statSync(keep).ino;

    await core.dispatch("inf:retention:purge", []);

    expect((await core.services.search.read({ words: WORD })).rows).toEqual([]);
    expect(holdsWord(path as string)).toBe(false);
    // A new file, not the old one emptied: its inode changed.
    expect(statSync(path as string).ino).not.toBe(before);
    rmSync(keep, { force: true });
  }, 120_000);
});
