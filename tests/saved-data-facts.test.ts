import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { beforeAll, describe, expect, it } from "vitest";
import { KNOWLEDGE_SCHEMA_VERSION } from "../src/core/storage/knowledgeStore";
import { MIGRATIONS } from "../src/core/storage/migrations";
import { PERSISTED_FORMAT_REVISION } from "../src/core/storage/savedDataCompatibility";
import { scratchDir } from "./helpers/scratchDirs.ts";

// Intent: scripts/app-switch.sh must say plainly whether the bundle being switched to changes
// the database or saved-data format, from its own ledgers against the record, naming each bundle
// by role and version, reading without writing (the facts src/core/storage/savedDataCompatibility.ts guards).

const script = resolve("scripts/saved-data-facts.mjs");

const ledger = (name: string, count: number) =>
  `export const ${name}: readonly string[] = [\n${Array.from({ length: count }, (_, i) => `  "CREATE TABLE t${i} (id INTEGER);",`).join("\n")}\n];\n`;
const format = (revision: number) => `export const PERSISTED_FORMAT_REVISION = ${revision};\n`;

type Build = { db: number; knowledge: number; format: number };

function git(repo: string, ...args: string[]) {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
}

/** One commit per build, holding the three source files the facts are read from. */
function repoWith(builds: Record<string, Build>) {
  const repo = scratchDir("saved-data-facts-repo-");
  git(repo, "init", "-q");
  git(repo, "config", "user.email", "t@example.com");
  git(repo, "config", "user.name", "t");
  const commits: Record<string, string> = {};
  for (const [name, b] of Object.entries(builds)) {
    mkdirSync(join(repo, "src/core/storage"), { recursive: true });
    writeFileSync(join(repo, "src/core/storage/migrations.ts"), ledger("MIGRATIONS", b.db));
    writeFileSync(
      join(repo, "src/core/storage/knowledgeStore.ts"),
      ledger("MIGRATIONS", b.knowledge),
    );
    writeFileSync(join(repo, "src/core/storage/savedDataCompatibility.ts"), format(b.format));
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "--allow-empty", "-m", name);
    commits[name] = git(repo, "rev-parse", "HEAD");
  }
  return { repo, commits };
}

function bundleAt(commit: string, version = "0.8.16-fork.3") {
  const dir = join(scratchDir("saved-data-facts-app-"), "Infinitary.app");
  mkdirSync(join(dir, "Contents/Resources"), { recursive: true });
  writeFileSync(join(dir, "Contents/Resources/self-map.json"), JSON.stringify({ version, commit }));
  return dir;
}

/** A data folder whose record sits at the given migration counts and format revision. */
function record(db: number | null, knowledge: number | null, formatRevision: number | null) {
  const dir = scratchDir("saved-data-facts-data-");
  const make = (path: string, count: number) => {
    mkdirSync(join(path, ".."), { recursive: true });
    const rows = Array.from(
      { length: count },
      (_, i) => `INSERT INTO schema_migrations VALUES (${i + 1});`,
    ).join("");
    const db = new Database(path);
    db.exec(`CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY);${rows}`);
    db.close();
  };
  if (db !== null) make(join(dir, "firstmate.db"), db);
  if (knowledge !== null) make(join(dir, "knowledge", "knowledge.db"), knowledge);
  if (formatRevision !== null)
    writeFileSync(
      join(dir, "saved-data-format.json"),
      JSON.stringify({ schemaVersion: 1, revision: formatRevision }),
    );
  return dir;
}

function facts(repo: string, bundle: string, live: string, dataDir: string) {
  const r = spawnSync(
    "node",
    [script, "--bundle", bundle, "--live", live, "--data-dir", dataDir, "--repo", repo],
    { encoding: "utf8" },
  );
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as { verdict: string; sentence: string };
}

function treeDigest(dir: string): string {
  const hash = createHash("sha256");
  const walk = (path: string) => {
    for (const name of readdirSync(path).sort()) {
      const full = join(path, name);
      if (statSync(full).isDirectory()) walk(full);
      else hash.update(`${full}\0${readFileSync(full).toString("base64")}\0`);
    }
  };
  walk(dir);
  return hash.digest("hex");
}

describe("scripts/saved-data-facts.mjs", () => {
  let repo = "";
  let commits: Record<string, string> = {};
  beforeAll(() => {
    ({ repo, commits } = repoWith({
      v1: { db: 3, knowledge: 2, format: 1 },
      sameAsV1: { db: 3, knowledge: 2, format: 1 },
      moreDb: { db: 4, knowledge: 2, format: 1 },
      moreKnowledge: { db: 3, knowledge: 3, format: 1 },
      newFormat: { db: 3, knowledge: 2, format: 2 },
    }));
  });
  const at = (name: string, version?: string) => bundleAt(commits[name] as string, version);
  const NEW = "0.8.17-fork.2";

  it("says the new bundle changes nothing when its ledgers and format equal the running bundle's", () => {
    const out = facts(repo, at("sameAsV1", NEW), at("v1"), record(3, 2, 1));
    expect(out.verdict).toBe("same");
    expect(out.sentence).toContain(
      "the running bundle (0.8.16-fork.3) can still open the data after it has run",
    );
    expect(out.sentence).toContain(`The bundle you are switching to (${NEW})`);
  });

  it("says a database migration changes the data and that the running bundle then refuses it", () => {
    const out = facts(repo, at("moreDb", NEW), at("v1"), record(3, 2, 1));
    expect(out.verdict).toBe("changes");
    expect(out.sentence).toContain("database (3 to 4 migrations)");
    expect(out.sentence).toContain("the running bundle (0.8.16-fork.3) refuses to open the data");
  });

  it("says a knowledge-collection migration in v2 changes the data", () => {
    const out = facts(repo, at("moreKnowledge"), at("v1"), record(3, 2, 1));
    expect(out.verdict).toBe("changes");
    expect(out.sentence).toContain("knowledge collection (2 to 3 migrations)");
  });

  it("says a new format revision changes the data even with no migration, and with no marker yet", () => {
    const out = facts(repo, at("newFormat"), at("v1"), record(3, 2, null));
    expect(out.verdict).toBe("changes");
    expect(out.sentence).toContain("saved-data format (revision 1 to 2)");
  });

  it("says the new bundle would refuse a record already newer than it reads", () => {
    const out = facts(repo, at("v1", NEW), at("v1"), record(4, 2, 1));
    expect(out.verdict).toBe("refuses");
    expect(out.sentence).toContain(`database (record 4, ${NEW} 3)`);
  });

  it("says unknown, never same, when a commit is not in the checkout", () => {
    const missing = bundleAt("0".repeat(40));
    const out = facts(repo, missing, at("v1"), record(3, 2, 1));
    expect(out.verdict).toBe("unknown");
    expect(out.sentence).toContain("unreadable");
  });

  it("compares with the record when the running bundle's own commit cannot be read, and says so", () => {
    const out = facts(repo, at("moreDb"), bundleAt("1".repeat(40)), record(3, 2, 1));
    expect(out.verdict).toBe("changes");
    expect(out.sentence).toContain("the running bundle's own build could not be read");
  });

  it("writes nothing into the data folder, the write-ahead log included", () => {
    const data = record(3, 2, 1);
    writeFileSync(join(data, "firstmate.db-wal"), "");
    const before = treeDigest(data);
    facts(repo, at("moreDb"), at("v1"), data);
    expect(treeDigest(data)).toBe(before);
    expect(readdirSync(data).sort()).toEqual([
      "firstmate.db",
      "firstmate.db-wal",
      "knowledge",
      "saved-data-format.json",
    ]);
  });

  it("reads this repository's own ledgers: the counts equal what the build embeds", () => {
    const head = git(resolve("."), "rev-parse", "HEAD");
    const out = spawnSync(
      "node",
      [
        script,
        "--bundle",
        bundleAt(head),
        "--live",
        bundleAt(head),
        "--data-dir",
        record(null, null, null),
      ],
      { encoding: "utf8" },
    );
    const parsed = JSON.parse(out.stdout) as {
      target: { database: number; knowledge: number; format: number };
    };
    expect(parsed.target).toMatchObject({
      database: MIGRATIONS.length,
      knowledge: KNOWLEDGE_SCHEMA_VERSION,
      format: PERSISTED_FORMAT_REVISION,
    });
  });
});
