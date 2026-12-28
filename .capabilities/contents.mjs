#!/usr/bin/env node
// Prints what the fork adds to the upstream version it stands on, newest first, as JSON: the title
// of each feature, improvement and fix in the release notes of the fork's own changes, with the day
// it landed.
// generate-self-source.mjs puts it in the build, and Settings lists it (docs/alpha.md, "Fork
// versions"). Prints null, with the reason on standard error, where the history does not reach back
// to where the fork began, as in a shallow clone: part of the list would read as all of it.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { base, commitsLines, DIR, entryFiles, git, succeeds } from "./ledger.mjs";

const NOTES = "release-notes/changes";
// Its commits bring upstream's changes in whole, so the notes they add are upstream's.
const CATCH_UPS = "upstream-catch-up-fixups.md";
const SYNC = `${DIR}/upstream-sync.md`;

const lines = (text) => text.split("\n").filter(Boolean);

/** Each named commit's nine digits, and whether its change is still the fork's own. */
function namedCommits() {
  const own = new Map();
  for (const file of entryFiles()) {
    const text = readFileSync(join(DIR, file), "utf8");
    const kept = file !== CATCH_UPS && !/^- Status: superseded/m.test(text);
    for (const name of commitsLines(text).join("\n").match(/[0-9a-f]{9}/g) ?? []) own.set(name, kept);
  }
  return own;
}

function contents(from) {
  const own = namedCommits();
  // A change that has just landed, or that a hotfix applied, has no name in the ledger yet. It sits
  // on the branch itself, while upstream's unnamed commits came in behind a merge.
  const onBranch = new Set(lines(git("rev-list", "--first-parent", "--no-merges", `${from}..HEAD`)));
  const isOwn = (commit) =>
    own.get(commit.slice(0, 9)) ??
    (onBranch.has(commit) && !git("diff-tree", "--no-commit-id", "--name-only", "-r", commit, "--", SYNC));

  const log = git("log", "--no-merges", "--no-renames", "--diff-filter=A", "--name-only", "--format=%x1e%H %cs", `${from}..HEAD`, "--", NOTES);
  const listed = new Map();
  for (const block of log.split("\x1e").slice(1)) {
    const [head, ...paths] = lines(block);
    const [commit, landed] = head.split(" ");
    if (!isOwn(commit)) continue;
    for (const path of paths.filter((path) => path.endsWith(".json") && existsSync(path)))
      for (const { id, title, kind } of JSON.parse(readFileSync(path, "utf8")).entries ?? [])
        if (!listed.has(id)) listed.set(id, { id, title, kind, landed });
  }
  return [...listed.values()];
}

const from = base();
const known = from !== undefined && succeeds("cat-file", "-e", `${from}^{commit}`);
if (!known) console.error(`contents: this clone's history does not reach ${from ?? "where the fork began"}, so the build lists nothing.`);
console.log(JSON.stringify(known ? contents(from) : null));
