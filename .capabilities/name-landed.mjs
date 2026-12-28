#!/usr/bin/env node
// Names each landed commit the ledger does not name yet, in the entry that commit edited or, for a
// commit a merge brought in that names no entry by itself, the entry its merged branch's change belongs
// to, and pushes the naming commits. fork-ledger.yml runs both forms; the README says what an author does.
//   name-landed.mjs --push <remote> <branch>   checks that branch out, names and pushes
//   name-landed.mjs --check <main>             says whether this branch's change could be named; writes nothing
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { base, commitsLines, DIR, entryFiles, entryOf, git, named, needsEntry, succeeds } from "./ledger.mjs";

const PLACEHOLDER = "none yet (named once it lands on the fork's main)";
const TRIES = 5;

const say = (text) => process.stdout.write(`${text}\n`);
const problem = (text) => {
  process.exitCode = 1;
  // GitHub shows an ::error line on the run's page, and reads no further than its line end.
  say(process.env.GITHUB_ACTIONS ? `::error title=Fork ledger::${text.replace(/[\r\n]+/g, " ")}` : text);
};

/** Where verify.sh's range starts: the commits these reach are not the fork's own. */
const before = () => [base(), "upstream/main"].filter((ref) => succeeds("rev-parse", "--verify", "-q", `${ref}^{commit}`));
const lines = (text) => text.split("\n").filter(Boolean);

/** The landed commits no entry names, oldest first, in verify.sh's range. */
function unnamed() {
  const listed = entryFiles().flatMap((file) =>
    commitsLines(readFileSync(join(DIR, file), "utf8")).flatMap((line) => line.match(/`[0-9a-f]{9}`/g) ?? []),
  );
  const names = new Set(listed.map((hash) => hash.slice(1, -1)));
  return lines(git("log", "--reverse", "--no-merges", "--format=%H", "HEAD", "--not", ...before())).filter(
    (commit) => !names.has(commit.slice(0, 9)) && needsEntry(`${commit}^`, commit),
  );
}

/**
 * For each commit a merge on main's own line brought in, the branches that brought it: each parent
 * after the first, with the entry that branch's whole change belongs to, or why it has none. The pull
 * request check judged that whole change, so a merge that keeps the branch's commits is named as a
 * squash of them would be.
 */
function mergedBranches() {
  const stops = before();
  const brought = new Map();
  for (const line of lines(git("log", "--first-parent", "--merges", "--format=%H %P", "HEAD", "--not", ...stops))) {
    const [merge, first, ...tips] = line.split(" ");
    for (const tip of tips) {
      const branch = { tip: tip.slice(0, 9), merge: merge.slice(0, 9) };
      try {
        branch.entry = entryOf(git("merge-base", first, tip), tip);
      } catch (error) {
        branch.reason = error.message;
      }
      for (const landed of lines(git("rev-list", tip, "--not", first, ...stops)))
        brought.set(landed, [...(brought.get(landed) ?? []), branch]);
    }
  }
  return brought;
}

/** The merged branch whose entry a commit goes in, from the branches that brought it; throws saying why none. */
function branchFor(branches = [], alone) {
  const [branch] = branches;
  if (!branch) throw new Error(alone);
  if (branch.entry && branches.every(({ entry }) => entry === branch.entry)) return branch;
  if (branches.length === 1)
    throw new Error(`${alone}; the branch ${branch.tip} merged in ${branch.merge} brought it, and as a whole ${branch.reason}`);
  const which = branches.map(({ tip, entry, reason }) => `${tip} (${entry ?? reason})`).join(", ");
  throw new Error(`${alone}; ${branches.length} merged branches brought it, which do not agree on an entry: ${which}`);
}

/** Names every commit that can be, one naming commit each; returns why each other one could not. */
function nameAll() {
  const left = [];
  let brought;
  for (const commit of unnamed()) {
    const name = commit.slice(0, 9);
    let entry;
    let branch;
    try {
      entry = entryOf(`${commit}^`, commit);
    } catch (alone) {
      try {
        brought ??= mergedBranches();
        branch = branchFor(brought.get(commit), alone.message);
        entry = branch.entry;
      } catch (error) {
        left.push(`${name} landed and is not named: ${error.message}. Run \`node ${DIR}/name-commit.mjs ${name} <entry>\` and land what it writes.`);
        continue;
      }
    }
    const run = spawnSync(process.execPath, [join(DIR, "name-commit.mjs"), name, entry, "--main", "HEAD"], {
      encoding: "utf8",
    });
    if (run.status !== 0) {
      left.push(`${name} landed and is not named in ${entry}: ${(run.stderr || String(run.error)).trim()}`);
      continue;
    }
    git("add", "--", DIR, "release-notes/changes");
    git("commit", "-q", "-m", `docs(fork): name the landed ${name} in ${DIR}`, "-m", `In ${DIR}/${entry}.`);
    say(`${name} is named in ${entry}${branch ? `, where the branch ${branch.tip} merged in ${branch.merge} belongs` : ""}.`);
  }
  return left;
}

function push(remote, branch) {
  if (git("status", "--porcelain")) throw new Error("the working copy has changes; commit or move them first");
  for (let tried = 1; ; tried++) {
    git("fetch", "-q", "--no-tags", remote, branch);
    const tip = git("rev-parse", "FETCH_HEAD");
    git("checkout", "-q", "--detach", tip);
    const left = nameAll();
    if (git("rev-parse", "HEAD") === tip) {
      say("No naming commit to push.");
      return left;
    }
    const pushed = spawnSync("git", ["push", "-q", remote, `HEAD:refs/heads/${branch}`], { encoding: "utf8" });
    if (pushed.status === 0) return left;
    // Only a newer commit on the branch is worth another try: the names go onto it.
    git("fetch", "-q", "--no-tags", remote, branch);
    if (tried === TRIES || git("rev-parse", "FETCH_HEAD") === tip) throw new Error(`git push failed: ${pushed.stderr.trim()}`);
    say(`${branch} moved before the push; naming again on its newest commit.`);
  }
}

function check(main) {
  const from = git("merge-base", main, "HEAD");
  if (!needsEntry(from, "HEAD")) return say("Only the ledger or the release notes change, so no entry is needed.");
  let entry;
  try {
    entry = entryOf(from, "HEAD");
    const text = git("show", `HEAD:${DIR}/${entry}`);
    if (commitsLines(text).some((line) => /\bthe commits? titled\b/.test(line)))
      throw new Error(`${entry} waits for its commit by a title, which can change before it lands`);
    named(text, entry, "0".repeat(9), "");
  } catch (error) {
    return problem(
      `The ledger could not name this change once it lands: ${error.message}. Edit or add the one entry it belongs to, and end that entry's Commits line with "${PLACEHOLDER}" (${DIR}/README.md, "Keeping it current").`,
    );
  }
  say(`Once this lands, its commit is named in ${DIR}/${entry}.`);
}

process.chdir(git("rev-parse", "--show-toplevel"));
const [mode, ...args] = process.argv.slice(2);
try {
  if (mode === "--push" && args.length === 2) for (const reason of push(...args)) problem(reason);
  else if (mode === "--check" && args.length === 1) check(args[0]);
  else problem("usage: name-landed.mjs --push <remote> <branch> | --check <main>");
} catch (error) {
  problem(error.stderr?.trim() || error.message);
}
