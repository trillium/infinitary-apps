#!/usr/bin/env node
// Writes a landed commit's name into one ledger entry's Commits line, and the release-notes
// exclusion that goes with a naming change. usage: name-commit.mjs <commit> <entry> [--main <ref>]
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LINE = "- Commits:";
// Not entries: verify.sh skips them too.
const NOT_ENTRIES = ["README.md", "upstream-sync.md"];

const fail = (message) => {
  process.stderr.write(`name-commit: ${message}\n`);
  process.exit(1);
};
const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const succeeds = (...args) => {
  try {
    git(...args);
    return true;
  } catch {
    return false;
  }
};

const args = process.argv.slice(2);
let main = "origin/main";
const mainFlag = args.indexOf("--main");
if (mainFlag !== -1) main = args.splice(mainFlag, 2)[1];
const [commit, entry] = args;
if (args.length !== 2 || !main) fail("usage: node .capabilities/name-commit.mjs <commit> <entry> [--main <ref>]");

process.chdir(git("rev-parse", "--show-toplevel"));
const dir = ".capabilities";
const entries = readdirSync(dir).filter((f) => f.endsWith(".md") && !NOT_ENTRIES.includes(f));
const file = entry.endsWith(".md") ? entry : `${entry}.md`;
if (!entries.includes(file)) fail(`no entry ${file} in ${dir}; write the entry first`);

// A bare fetch updates the current branch's remote, which need not be the one holding main.
const refresh = `run \`git fetch ${main.replace("/", " ")}\` first`;
if (!succeeds("rev-parse", "--verify", "-q", `${commit}^{commit}`)) fail(`${commit} is not a commit here; ${refresh}`);
if (!succeeds("rev-parse", "--verify", "-q", `${main}^{commit}`)) fail(`${main} is not a ref here; pass --main`);
const full = git("rev-parse", `${commit}^{commit}`);
// verify.sh compares nine characters.
const name = full.slice(0, 9);
if (!succeeds("merge-base", "--is-ancestor", full, main)) fail(`${name} has not landed on ${main}; ${refresh}`);

const base = readFileSync(join(dir, "verify.sh"), "utf8").match(/^BASE=(\S+)/m)?.[1];
if (!base) fail("verify.sh names no BASE");
const upstream = succeeds("rev-parse", "--verify", "-q", "upstream/main") ? "upstream/main" : base;
if ([base, upstream].some((ref) => succeeds("merge-base", "--is-ancestor", full, ref)))
  fail(`${name} is upstream's history, not a fork commit`);
if (git("rev-list", "--parents", "-n", "1", full).split(" ").length > 2) fail(`${name} is a merge, which no entry names`);
const touched = git("diff-tree", "--no-commit-id", "--name-only", "-r", "--root", full).split("\n");
if (touched.every((path) => path.startsWith(`${dir}/`) || path.startsWith("release-notes/")))
  fail(`${name} edits only the ledger or release notes, which needs no entry`);

const commitsLines = (text) => text.split("\n").filter((l) => l.startsWith(LINE));
for (const other of entries) {
  if (other !== file && commitsLines(readFileSync(join(dir, other), "utf8")).some((l) => l.includes(`\`${name}\``)))
    fail(`${name} is already named in ${other}`);
}

const path = join(dir, file);
const text = readFileSync(path, "utf8");
const lines = commitsLines(text);
if (lines.length !== 1) fail(`${file} has ${lines.length} Commits lines, not one`);
const [line] = lines;

const [, listed, rest] = line.slice(LINE.length).match(/^((?:[\s,]*`[0-9a-f]{9}`)*)(.*)$/);
const hashes = listed.match(/[0-9a-f]{9}/g) ?? [];
if (hashes.includes(name)) {
  process.stdout.write(`${file} already names ${name}; nothing to change\n`);
  process.exit(0);
}

// The wordings the ledger has used for a commit that had not landed yet. Anything else was
// written to be kept, or needs a person to read it.
const stale = [
  /^\s*none yet\b.*$/,
  /^\s*named by the docs commit that follows the landing$/,
  /^\s*this change$/,
  /^;.*\bnamed here once it lands$/,
];
let tail = rest.trimEnd();
if (stale.some((pattern) => pattern.test(tail))) tail = "";
const titled = tail.match(/^(?:,\s*and)?\s*the commits? titled (.+)$/);
if (titled) {
  const subject = git("log", "-1", "--format=%s", full).replace(/ \(#\d+\)$/, "");
  const titles = titled[1].split(/ and (?=[a-z]+(?:\([^)]*\))?!?: )/);
  if (!titles.includes(subject)) fail(`${file} waits for "${titled[1]}", and ${name} is "${subject}"`);
  const left = titles.filter((title) => title !== subject);
  tail = left.length ? `, and the commit${left.length > 1 ? "s" : ""} titled ${left.join(" and ")}` : "";
} else if (tail) {
  fail(`${file} has wording this script does not know on its Commits line: ${tail.trim()}`);
}

const named = [...hashes, name].map((hash) => `\`${hash}\``).join(" ");
writeFileSync(path, text.replace(line, () => `${LINE} ${named}${tail}`));

const id = `fork-capabilities-${file.slice(0, -3)}-${name}`;
const note = join("release-notes", "changes", `${id}.json`);
if (existsSync("release-notes/changes") && !existsSync(note)) {
  const reason = `Names a landed commit in the fork's .capabilities/${file}; it changes no code a person runs.`;
  writeFileSync(note, `${JSON.stringify({ entries: [], exclusions: [{ id, reason }] }, null, 2)}\n`);
  process.stdout.write(`wrote ${path} and ${note}\n`);
} else {
  process.stdout.write(`wrote ${path}\n`);
}
