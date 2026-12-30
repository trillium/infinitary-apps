#!/usr/bin/env node
// Names each landed commit the ledger does not name yet, in the entry that commit edited or, for a
// commit that names no entry by itself, the entry its merged branch's change belongs to, or else the
// entry the update of the branch that landed it belongs to, and pushes the naming commits. fork-ledger.yml
// runs both forms; the README says what an author does.
//   name-landed.mjs --push <remote> <branch> [--landings <file>]   checks that branch out, names and pushes;
//     the file lists the branch's updates, one "<before> <after>" pair of full hashes a line
//   name-landed.mjs --check <main>             says whether this branch's change could be named; writes nothing
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { base, commitsLines, DIR, entryFiles, entryOf, git, named, needsEntry, succeeds } from "./ledger.mjs";

const PLACEHOLDER = "none yet (named once it lands on the fork's main)";
const TRIES = 5;
// The checks main's lock requires. A naming commit edits only the ledger, so it is marked passed.
const REQUIRED = ["Pull request · Code checks (Linux)", "Pull request · Fork ledger entry"];
const NAMING = "refs/heads/tmp/ledger-naming";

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
      const name = tip.slice(0, 9);
      const branch = { name, what: `the branch ${name} merged in ${merge.slice(0, 9)}`, ...place(git("merge-base", first, tip), tip) };
      for (const landed of lines(git("rev-list", tip, "--not", first, ...stops)))
        brought.set(landed, [...(brought.get(landed) ?? []), branch]);
    }
  }
  return brought;
}

const FULL = /^[0-9a-f]{40}$/;
// GitHub writes zeros for the side of an update that created or deleted the branch.
const NONE = /^0+$/;

/**
 * For each commit an update of the branch landed beside others, the updates that landed it, each with
 * the entry its whole change belongs to, or why it has none. A rebase merge or a fast-forward push lands
 * a branch's commits with no merge commit, so its update is all that groups them, as the pull request
 * check grouped them on the branch. An update counts only while it stands: it moved the branch forward,
 * and what it moved to is still on it. A force push's range is no change anyone checked.
 */
function landingsIn(file) {
  const stops = before();
  const brought = new Map();
  const pairs = new Set(
    lines(readFileSync(file, "utf8"))
      .map((line) => line.trim().split(/\s+/))
      .filter(([from, to]) => FULL.test(from) && FULL.test(to) && !NONE.test(from) && !NONE.test(to))
      .map(([from, to]) => `${from} ${to}`),
  );
  for (const pair of pairs) {
    const [from, to] = pair.split(" ");
    if (!succeeds("merge-base", "--is-ancestor", from, to) || !succeeds("merge-base", "--is-ancestor", to, "HEAD")) continue;
    const landed = lines(git("rev-list", "--no-merges", to, "--not", from, ...stops));
    // One commit alone says no more than that commit does.
    if (landed.length < 2) continue;
    const range = `${from.slice(0, 9)}..${to.slice(0, 9)}`;
    let read;
    const landing = {
      name: range,
      what: `the push ${range}`,
      // Placed only once a commit needs it: in the job's checkout each entry's text is fetched from GitHub.
      get entry() {
        read ??= place(from, to);
        return read.entry;
      },
      get reason() {
        read ??= place(from, to);
        return read.reason;
      },
    };
    for (const commit of landed) brought.set(commit, [...(brought.get(commit) ?? []), landing]);
  }
  return brought;
}

/** The entry the step between two versions belongs to, or why it has none. */
function place(from, to) {
  try {
    return { entry: entryOf(from, to) };
  } catch (error) {
    return { reason: error.message };
  }
}

/**
 * The group whose entry a commit goes in, from the merged branches that brought it or the updates that
 * landed it; throws saying why none.
 */
function groupFor(groups = [], alone, { verb, many }) {
  const [group] = groups;
  if (!group) throw new Error(alone);
  if (group.entry && groups.every(({ entry }) => entry === group.entry)) return group;
  if (groups.length === 1) throw new Error(`${alone}; ${group.what} ${verb} it, and as a whole ${group.reason}`);
  const which = groups.map(({ name, entry, reason }) => `${name} (${entry ?? reason})`).join(", ");
  throw new Error(`${alone}; ${groups.length} ${many} ${verb} it, which do not agree on an entry: ${which}`);
}

/**
 * Names every commit that can be, one naming commit each; returns why each other one could not. A
 * commit a merge brought in goes by its merged branch, which is narrower than the update that landed it.
 */
function nameAll(updates) {
  const left = [];
  let brought;
  let landed;
  for (const commit of unnamed()) {
    const name = commit.slice(0, 9);
    let entry;
    let group;
    try {
      entry = entryOf(`${commit}^`, commit);
    } catch (alone) {
      try {
        brought ??= mergedBranches();
        const branches = brought.get(commit);
        if (branches || !updates) group = groupFor(branches, alone.message, { verb: "brought", many: "merged branches" });
        else {
          landed ??= landingsIn(updates);
          group = groupFor(landed.get(commit), alone.message, { verb: "landed", many: "pushes" });
        }
        entry = group.entry;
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
    say(`${name} is named in ${entry}${group ? `, where ${group.what} belongs` : ""}.`);
  }
  return left;
}

/** GitHub takes a status only on a commit it holds, so the commit goes up on a side branch first. */
function markPassed(remote) {
  const [, repository] = /^https:\/\/github\.com\/(.+?)(?:\.git)?\/?$/.exec(git("remote", "get-url", remote)) ?? [];
  if (!repository) return;
  git("push", "-q", "--force", remote, `HEAD:${NAMING}`);
  const sha = git("rev-parse", "HEAD");
  for (const context of REQUIRED) {
    const sent = spawnSync(
      "gh",
      ["api", `repos/${repository}/statuses/${sha}`, "-f", "state=success", "-f", `context=${context}`, "-f", "description=Ledger naming only"],
      { encoding: "utf8" },
    );
    if (sent.status !== 0) throw new Error(`could not mark ${sha.slice(0, 9)} passed: ${(sent.stderr || String(sent.error)).trim()}`);
  }
}

function push(remote, branch, updates) {
  if (git("status", "--porcelain")) throw new Error("the working copy has changes; commit or move them first");
  for (let tried = 1; ; tried++) {
    git("fetch", "-q", "--no-tags", remote, branch);
    const tip = git("rev-parse", "FETCH_HEAD");
    git("checkout", "-q", "--detach", tip);
    const left = nameAll(updates);
    if (git("rev-parse", "HEAD") === tip) {
      say("No naming commit to push.");
      return left;
    }
    markPassed(remote);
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

const [mode, ...args] = process.argv.slice(2);
// A relative path names a file from where the script started, before it moves to the repository's top.
const updates = args[2] === "--landings" && args[3] ? resolve(args[3]) : undefined;
process.chdir(git("rev-parse", "--show-toplevel"));
try {
  if (mode === "--push" && (args.length === 2 || (args.length === 4 && updates)))
    for (const reason of push(args[0], args[1], updates)) problem(reason);
  else if (mode === "--check" && args.length === 1) check(args[0]);
  else problem("usage: name-landed.mjs --push <remote> <branch> [--landings <file>] | --check <main>");
} catch (error) {
  problem(error.stderr?.trim() || error.message);
}
