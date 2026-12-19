#!/usr/bin/env node
// Names each landed commit the ledger does not name yet, in the entry that commit edited, and pushes
// the naming commits. fork-ledger.yml runs both forms; the README says what an author does.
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

/** The landed commits no entry names, oldest first, in verify.sh's range. */
function unnamed() {
  const listed = entryFiles().flatMap((file) =>
    commitsLines(readFileSync(join(DIR, file), "utf8")).flatMap((line) => line.match(/`[0-9a-f]{9}`/g) ?? []),
  );
  const names = new Set(listed.map((hash) => hash.slice(1, -1)));
  const before = [base(), "upstream/main"].filter((ref) => succeeds("rev-parse", "--verify", "-q", `${ref}^{commit}`));
  return git("log", "--reverse", "--no-merges", "--format=%H", "HEAD", "--not", ...before)
    .split("\n")
    .filter((commit) => commit && !names.has(commit.slice(0, 9)) && needsEntry(`${commit}^`, commit));
}

/** Names every commit that can be, one naming commit each; returns why each other one could not. */
function nameAll() {
  const left = [];
  for (const commit of unnamed()) {
    const name = commit.slice(0, 9);
    let entry;
    try {
      entry = entryOf(`${commit}^`, commit);
    } catch (error) {
      left.push(`${name} landed and is not named: ${error.message}. Run \`node ${DIR}/name-commit.mjs ${name} <entry>\` and land what it writes.`);
      continue;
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
    say(`${name} is named in ${entry}.`);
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
