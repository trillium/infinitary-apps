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
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const LEDGERS = {
  database: { path: "src/core/storage/migrations.ts", name: "MIGRATIONS" },
  knowledge: { path: "src/core/storage/knowledgeStore.ts", name: "MIGRATIONS" },
};
const FORMAT_PATH = "src/core/storage/savedDataCompatibility.ts";

/** The number of entries in the array literal `name` is set to; null when it cannot be counted. */
export function countLedger(source, name) {
  const file = ts.createSourceFile("ledger.ts", source, ts.ScriptTarget.Latest, true);
  let count = null;
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText(file) === name &&
      node.initializer &&
      ts.isArrayLiteralExpression(node.initializer)
    ) {
      // A spread's length is not readable here; saying so beats a wrong number.
      count = node.initializer.elements.some(ts.isSpreadElement)
        ? null
        : node.initializer.elements.length;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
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
  try {
    const facts = {
      commit,
      database: countLedger(read(LEDGERS.database.path), LEDGERS.database.name),
      knowledge: countLedger(read(LEDGERS.knowledge.path), LEDGERS.knowledge.name),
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
    const out = execFileSync(
      "sqlite3",
      ["-readonly", copy, "SELECT COALESCE(MAX(version), 0) FROM schema_migrations;"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();
    return { version: Number(out) };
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
 * The verdict, from the facts. v1 refuses the data once v2 has run when v2 would
 * write a database version or format revision v1's own build does not know.
 */
export function judge({ target, live, record }) {
  if (target.why) return verdict("unknown", `v2's saved-data facts are unreadable: ${target.why}.`);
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
  if (dbNow > target.database) behind.push(`the database (record ${dbNow}, v2 ${target.database})`);
  if (knowNow > target.knowledge)
    behind.push(`the knowledge collection (record ${knowNow}, v2 ${target.knowledge})`);
  if (record.format.revision !== undefined && record.format.revision !== target.format)
    behind.push(`the saved-data format (record ${record.format.revision}, v2 ${target.format})`);
  if (behind.length)
    return verdict(
      "refuses",
      `v2 would refuse the saved data now: it is newer than v2 reads in ${behind.join(" and ")}. Do not switch to it.`,
    );

  // v1's own build is the yardstick for "v1 refuses". Without it the record is the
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
    ? ` (v1's own build could not be read: ${live.why}; compared with what the record holds instead)`
    : "";
  if (changes.length)
    return verdict(
      "changes",
      `v2 CHANGES your saved data: ${changes.join(" and ")}. Once v2 has run, v1 refuses to open the data, so a rollback needs the data folder's backup, not just the old bundle${basis}.`,
    );
  return verdict(
    "same",
    `v2 changes neither the database nor the saved-data format, so v1 can still open the data after v2 has run${basis}.`,
  );
}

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
  const record = {
    database: recordedVersion(join(dataDir, "firstmate.db")),
    knowledge: recordedVersion(join(dataDir, "knowledge", "knowledge.db")),
    format: recordedFormat(dataDir),
  };
  console.log(JSON.stringify({ ...judge({ target, live, record }), target, live, record }));
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv.slice(2)));
}
