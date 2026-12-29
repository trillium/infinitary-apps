#!/usr/bin/env node
// Says whether installing a bundle changes the database or saved-data format,
// for scripts/app-switch.sh (docs/rebuild.md, "Switching between two builds").
// It reads only: git objects, a private copy of each database, the format
// marker. Nothing in the data folder is written.
//
//   node scripts/saved-data-facts.mjs --bundle <app> --live <app> --data-dir <dir> [--repo <checkout>]
//
// A built bundle holds no readable migration list, so each bundle's facts come
// from the commit its Resources/self-map.json names, read from the checkout's
// git history: the length of the two embedded ledgers and the format revision
// src/core/storage/savedDataCompatibility.ts guards. The record's facts come
// from the databases' own schema_migrations and the format marker.
//
// Exit 0 with one JSON line on stdout; "verdict" is one of
//   same     the bundle opens the record and changes nothing v1 reads
//   changes  the bundle changes the format: v1 refuses the data once it has run
//   refuses  the record is already newer than the bundle: it would refuse the data
//   unknown  a fact could not be read; "why" says which

import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, posix } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const Database = createRequire(import.meta.url)("better-sqlite3");

const LEDGERS = {
  database: { path: "src/core/storage/migrations.ts", name: "MIGRATIONS" },
  knowledge: { path: "src/core/storage/knowledgeStore.ts", name: "MIGRATIONS" },
};
const FORMAT_PATH = "src/core/storage/savedDataCompatibility.ts";

/**
 * The number of entries in the array literal `name` is set to; null when it cannot be counted.
 * A spread of an imported array counts that array's entries, read through `readImport`.
 */
export function countLedger(source, name, readImport) {
  const file = ts.createSourceFile("ledger.ts", source, ts.ScriptTarget.Latest, true);
  const imports = new Map();
  let entries = null;
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) {
      const named = node.importClause?.namedBindings;
      if (named && ts.isNamedImports(named))
        for (const one of named.elements) imports.set(one.name.text, node.moduleSpecifier.text);
    }
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText(file) === name &&
      node.initializer &&
      ts.isArrayLiteralExpression(node.initializer)
    )
      entries = node.initializer.elements;
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (entries === null) return null;
  let count = 0;
  for (const entry of entries) {
    if (!ts.isSpreadElement(entry)) {
      count += 1;
      continue;
    }
    // A spread whose length is not readable here says so, which beats a wrong number.
    const from = ts.isIdentifier(entry.expression) && imports.get(entry.expression.text);
    if (!from || !readImport) return null;
    const spread = countLedger(readImport(from), entry.expression.text);
    if (spread === null) return null;
    count += spread;
  }
  return count;
}

export function formatRevision(source) {
  const match = /export const PERSISTED_FORMAT_REVISION\s*=\s*(\d+)/.exec(source);
  return match ? Number(match[1]) : null;
}

function git(repo, args) {
  return execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** What the build at `commit` writes: both ledger lengths and the format revision. */
export function buildFacts(repo, commit) {
  const read = (path) => git(repo, ["show", `${commit}:${path}`]);
  const count = ({ path, name }) =>
    countLedger(read(path), name, (from) => read(`${posix.join(posix.dirname(path), from)}.ts`));
  try {
    const facts = {
      commit,
      database: count(LEDGERS.database),
      knowledge: count(LEDGERS.knowledge),
      format: formatRevision(read(FORMAT_PATH)),
    };
    const missing = Object.entries(facts)
      .filter(([, value]) => value === null)
      .map(([key]) => key);
    return missing.length ? { commit, why: `could not read ${missing.join(", ")} at ${commit}` } : facts;
  } catch {
    return { commit, why: `commit ${commit} is not in ${repo}` };
  }
}

export function bundleCommit(bundle) {
  try {
    const map = JSON.parse(readFileSync(join(bundle, "Contents/Resources/self-map.json"), "utf8"));
    return typeof map.commit === "string" && /^[0-9a-f]{40}$/.test(map.commit) ? map.commit : null;
  } catch {
    return null;
  }
}

/** The newest recorded migration of a SQLite file, read from a private copy with the file opened read-only. */
export function recordedVersion(dbPath) {
  if (!existsSync(dbPath)) return { absent: true };
  const dir = mkdtempSync(join(tmpdir(), "saved-data-facts-"));
  try {
    const copy = join(dir, "record.db");
    copyFileSync(dbPath, copy);
    // The write-ahead log holds committed changes the main file does not yet.
    if (existsSync(`${dbPath}-wal`)) copyFileSync(`${dbPath}-wal`, `${copy}-wal`);
    // Opening a WAL database read-only still needs its shared-memory file; the private copy lets it make one.
    const db = new Database(copy, { readonly: true });
    try {
      const row = db.prepare("SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations").get();
      return { version: Number(row.version) };
    } finally {
      db.close();
    }
  } catch {
    return { unreadable: true };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function recordedFormat(dataDir) {
  const path = join(dataDir, "saved-data-format.json");
  if (!existsSync(path)) return { absent: true };
  try {
    const value = JSON.parse(readFileSync(path, "utf8"));
    return Number.isInteger(value.revision) ? { revision: value.revision } : { unreadable: true };
  } catch {
    return { unreadable: true };
  }
}

/**
 * The verdict, from the facts. The running bundle refuses the data once the new one
 * has run when the new one would write a database version or format revision the
 * running bundle's own build does not know. Sentences name the two by role and version.
 */
export function judge({ target, live, record, targetVersion = "the new bundle", liveVersion = "the running bundle" }) {
  const next = `the bundle you are switching to (${targetVersion})`;
  const running = `the running bundle (${liveVersion})`;
  if (target.why) return verdict("unknown", `The saved-data facts of ${next} are unreadable: ${target.why}.`);
  const unreadable = [
    record.database.unreadable && "the record's database",
    record.knowledge.unreadable && "the knowledge collection",
    record.format.unreadable && "the saved-data format marker",
  ].filter(Boolean);
  if (unreadable.length)
    return verdict("unknown", `${unreadable.join(" and ")} could not be read.`);

  const behind = [];
  const dbNow = record.database.version ?? 0;
  const knowNow = record.knowledge.version ?? 0;
  if (dbNow > target.database) behind.push(`the database (record ${dbNow}, ${targetVersion} ${target.database})`);
  if (knowNow > target.knowledge)
    behind.push(`the knowledge collection (record ${knowNow}, ${targetVersion} ${target.knowledge})`);
  if (record.format.revision !== undefined && record.format.revision !== target.format)
    behind.push(`the saved-data format (record ${record.format.revision}, ${targetVersion} ${target.format})`);
  if (behind.length)
    return verdict(
      "refuses",
      `${cap(next)} would refuse the saved data now: it is newer than that bundle reads in ${behind.join(" and ")}. Do not switch to it.`,
    );

  // The running bundle's own build is the yardstick for "it refuses". Without it the record is the
  // best lower bound: v1 has opened at least that much.
  const v1 = live.why
    ? { database: dbNow, knowledge: knowNow, format: record.format.revision ?? target.format, estimated: true }
    : live;
  const changes = [];
  if (target.database > v1.database)
    changes.push(`the database (${v1.database} to ${target.database} migrations)`);
  if (target.knowledge > v1.knowledge)
    changes.push(`the knowledge collection (${v1.knowledge} to ${target.knowledge} migrations)`);
  if (target.format !== v1.format)
    changes.push(`the saved-data format (revision ${v1.format} to ${target.format})`);
  const basis = v1.estimated
    ? ` (the running bundle's own build could not be read: ${live.why}; compared with what the record holds instead)`
    : "";
  if (changes.length)
    return verdict(
      "changes",
      `${cap(next)} CHANGES your saved data: ${changes.join(" and ")}. Once it has run, ${running} refuses to open the data, so the switch copies the database, the knowledge collection and the format marker first, and going back means restoring that copy (docs/rebuild.md, "Restoring the copy"), not just renaming the old bundle${basis}.`,
    );
  return verdict(
    "same",
    `${cap(next)} changes neither the database nor the saved-data format, so ${running} can still open the data after it has run${basis}.`,
  );
}

const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function verdict(kind, sentence) {
  return { verdict: kind, sentence };
}

function argValue(argv, flag) {
  const at = argv.indexOf(flag);
  return at >= 0 ? argv[at + 1] : undefined;
}

export function main(argv) {
  const bundle = argValue(argv, "--bundle");
  const liveBundle = argValue(argv, "--live");
  const dataDir = argValue(argv, "--data-dir");
  const repo = resolve(argValue(argv, "--repo") ?? join(fileURLToPath(import.meta.url), "../.."));
  if (!bundle || !dataDir) {
    console.error(
      "usage: saved-data-facts.mjs --bundle <app> [--live <app>] --data-dir <dir> [--repo <checkout>]",
    );
    return 2;
  }
  const commitOf = (path) => (path ? bundleCommit(path) : null);
  const facts = (path) => {
    const commit = commitOf(path);
    return commit
      ? buildFacts(repo, commit)
      : { why: `${path ?? "the running bundle"} names no source commit in Resources/self-map.json` };
  };
  const target = facts(bundle);
  const live = facts(liveBundle);
  const versionOf = (path) => {
    try {
      return JSON.parse(readFileSync(join(path, "Contents/Resources/self-map.json"), "utf8")).version;
    } catch {
      return undefined;
    }
  };
  const record = {
    database: recordedVersion(join(dataDir, "firstmate.db")),
    knowledge: recordedVersion(join(dataDir, "knowledge", "knowledge.db")),
    format: recordedFormat(dataDir),
  };
  console.log(JSON.stringify({ ...judge({ target, live, record, targetVersion: versionOf(bundle), liveVersion: versionOf(liveBundle) }), target, live, record }));
  return 0;
}

// Compared by real path: started through a linked folder, argv[1] is the link and import.meta.url the target.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  process.exit(main(process.argv.slice(2)));
}
