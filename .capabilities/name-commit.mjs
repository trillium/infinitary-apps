#!/usr/bin/env node
// Writes a landed commit's name into one ledger entry's Commits line, and the release-notes
// exclusion that goes with a naming change. usage: name-commit.mjs <commit> <entry> [--main <ref>]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { base as ledgerBase, commitsLines, DIR, entryFiles, git, named, needsEntry, succeeds } from "./ledger.mjs";

const fail = (message) => {
  process.stderr.write(`name-commit: ${message}\n`);
  process.exit(1);
};

const args = process.argv.slice(2);
let main = "origin/main";
const mainFlag = args.indexOf("--main");
if (mainFlag !== -1) main = args.splice(mainFlag, 2)[1];
const [commit, entry] = args;
if (args.length !== 2 || !main) fail("usage: node .capabilities/name-commit.mjs <commit> <entry> [--main <ref>]");

process.chdir(git("rev-parse", "--show-toplevel"));
const entries = entryFiles();
const file = entry.endsWith(".md") ? entry : `${entry}.md`;
if (!entries.includes(file)) fail(`no entry ${file} in ${DIR}; write the entry first`);

// A bare fetch updates the current branch's remote, which need not be the one holding main.
const refresh = `run \`git fetch ${main.replace("/", " ")}\` first`;
if (!succeeds("rev-parse", "--verify", "-q", `${commit}^{commit}`)) fail(`${commit} is not a commit here; ${refresh}`);
if (!succeeds("rev-parse", "--verify", "-q", `${main}^{commit}`)) fail(`${main} is not a ref here; pass --main`);
const full = git("rev-parse", `${commit}^{commit}`);
// verify.sh compares nine characters.
const name = full.slice(0, 9);
if (!succeeds("merge-base", "--is-ancestor", full, main)) fail(`${name} has not landed on ${main}; ${refresh}`);

const base = ledgerBase();
if (!base) fail("verify.sh names no BASE");
const upstream = succeeds("rev-parse", "--verify", "-q", "upstream/main") ? "upstream/main" : base;
if ([base, upstream].some((ref) => succeeds("merge-base", "--is-ancestor", full, ref)))
  fail(`${name} is upstream's history, not a fork commit`);
if (git("rev-list", "--parents", "-n", "1", full).split(" ").length > 2) fail(`${name} is a merge, which no entry names`);
if (!needsEntry(`${full}^`, full)) fail(`${name} edits only the ledger or release notes, which needs no entry`);

for (const other of entries) {
  if (other !== file && commitsLines(readFileSync(join(DIR, other), "utf8")).some((l) => l.includes(`\`${name}\``)))
    fail(`${name} is already named in ${other}`);
}

const path = join(DIR, file);
let text;
try {
  text = named(readFileSync(path, "utf8"), file, name, git("log", "-1", "--format=%s", full).replace(/ \(#\d+\)$/, ""));
} catch (error) {
  fail(error.message);
}
if (text === undefined) {
  process.stdout.write(`${file} already names ${name}; nothing to change\n`);
  process.exit(0);
}
writeFileSync(path, text);

// A release note's id takes lowercase letters, digits and hyphens only, and an entry's file may be named fork_….
const id = `fork-capabilities-${file.slice(0, -3).replaceAll("_", "-")}-${name}`;
const note = join("release-notes", "changes", `${id}.json`);
if (existsSync("release-notes/changes") && !existsSync(note)) {
  const reason = `Names a landed commit in the fork's .capabilities/${file}; it changes no code a person runs.`;
  writeFileSync(note, `${JSON.stringify({ entries: [], exclusions: [{ id, reason }] }, null, 2)}\n`);
  process.stdout.write(`wrote ${path} and ${note}\n`);
} else {
  process.stdout.write(`wrote ${path}\n`);
}
