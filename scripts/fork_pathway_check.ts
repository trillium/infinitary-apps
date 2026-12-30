/**
 * The fork pathway check (.capabilities/fork-pathway-check.md; docs/testing.md,
 * "The fork's lines in upstream's files"). The captain's rule for this fork:
 * "never split or restructure an upstream file", and "Keep the fork's change
 * to an upstream file as small as possible; if that change gets big, put the
 * bulk in a file of the fork's own and leave a small hook in upstream's
 * file". Upstream may change the same file differently, so every line the
 * fork changes there is one the next upstream merge can conflict on.
 *
 * A file's fork lines are the lines added plus the lines removed between
 * upstream's copy, at the commit `.capabilities/upstream-sync.md` names, and
 * the fork's. The check counts them for each upstream code file a change
 * touches, at the change's base and in the working copy, uncommitted edits
 * included, and refuses a file that carries more than `FORK_HOOK_BUDGET` and
 * more than at the base: a file already over the budget passes until a
 * change adds to it. It also refuses a change that deletes or renames a file
 * upstream has. A change that moves the commit upstream-sync.md names is an
 * upstream merge: each side is counted against its own commit, and what grew
 * is listed, never refused. So is a change on a branch that was open when the
 * check began (`OPEN_WORK`), which the rule arrived too late to shape.
 *
 *   node scripts/fork_pathway_check.ts          reads the change's base from CHANGE_BASE, else its merge base with main
 *   node scripts/fork_pathway_check.ts --list   each upstream code file that carries fork lines, heaviest first
 *
 * Upstream's commit is read only when a change touches an upstream code file
 * or deletes or renames a file, and as the name check reads it
 * (`readUpstream`): a clone that lacks the commit gets its trees, and the
 * contents of only the files being counted, in a throwaway repository. When
 * upstream does not answer the check fails and says so, since nothing else
 * can count the lines. Plain Node type stripping, no install.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { baseRef } from "./check-changed.ts";
import { isCodeFile } from "./file-sizes.ts";
import { readUpstream, type Upstream, UpstreamUnread } from "./fork_name_check.ts";
import { forkPath } from "./fork_rename.ts";
import { printErrors } from "./github-errors.ts";
import { carriedCommit, carriedCommitIn, readUpstreamFiles, UPSTREAM_SYNC } from "./upstream-files.ts";

type Git = Upstream["git"];

const gitAt =
  (root: string): Git =>
  (args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });

/**
 * The captain's pick on the check's plan ("10 lines: room for an import, a
 * call and a field"): the fork lines an upstream code file may carry before a
 * change may no longer add to them.
 */
export const FORK_HOOK_BUDGET = 10;

/**
 * The work open when the check began: the branch of each pull request open
 * then and of each task already started, one line each. When the check was
 * built, 19 of the 32 open pull requests added to upstream files already over
 * the budget, so refusing them would have stopped work the rule arrived too
 * late to shape. A line is the first 16 characters of the branch name's
 * SHA-256, since a branch not pushed yet has no public name. The list only
 * shrinks: a change that adds a line is refused.
 */
export const OPEN_WORK = ".capabilities/fork-pathway-open-work.txt";

/** A branch's line in `OPEN_WORK`. */
export const openWorkLine = (branch: string): string => createHash("sha256").update(branch).digest("hex").slice(0, 16);

const openWorkLines = (text: string): Set<string> =>
  new Set(text.split("\n").filter((line) => line !== "" && !line.startsWith("#")));

/**
 * The branch a change is on: the pull request's own branch where GitHub
 * checks its merge commit out on no branch, and the checked-out branch
 * anywhere else. Empty on a commit checked out by itself.
 */
export function changeBranch(root: string, env: Readonly<Record<string, string | undefined>> = process.env): string {
  return env.GITHUB_HEAD_REF || gitAt(root)(["branch", "--show-current"]).trim();
}

/** How many files a listing of what a change grew names; `--list` names every file. */
const MERGE_LISTING = 10;

/**
 * How many paths one git command names. An upstream merge touches thousands,
 * and Windows gives a whole command line 32 KiB.
 */
const PATHS_A_COMMAND = 200;

/**
 * The smallest difference, whatever diff algorithm a computer's own git
 * settings name, so a file counts the same on every computer.
 */
const COUNT = ["--literal-pathspecs", "diff", "--numstat", "-z", "--no-renames", "--diff-algorithm=minimal", "--no-ext-diff", "--no-textconv"];

/** One row of git's counts: a binary file's row counts no lines. */
const counted = (added = "", removed = ""): number => (Number(added) || 0) + (Number(removed) || 0);

/**
 * Each file's fork lines: the lines added plus the lines removed from
 * upstream's copy at `commit` to the copy at `side`, or to the working copy
 * when no side is named. A file as upstream has it has no row.
 */
function forkLines(git: Git, commit: string, paths: readonly string[], side?: string): Map<string, number> {
  const lines = new Map<string, number>();
  for (let at = 0; at < paths.length; at += PATHS_A_COMMAND) {
    const rows = git([...COUNT, commit, ...(side ? [side] : []), "--", ...paths.slice(at, at + PATHS_A_COMMAND)]);
    for (const row of rows.split("\0").filter(Boolean)) {
      const [added, removed, path = ""] = row.split("\t");
      lines.set(path, counted(added, removed));
    }
  }
  return lines;
}

/**
 * The fork lines of a file git does not track yet. A commit's difference
 * with the working copy reads such a file as deleted, so its upstream copy
 * is compared with the file itself.
 */
function untrackedForkLines(git: Git, commit: string, path: string): number {
  const [added, removed] = git([...COUNT, `${commit}:${path}`, path]).split("\t");
  return counted(added, removed);
}

/**
 * What a change does to the tree since `base`, as one `git add -A` would
 * commit it: the files it leaves in place, changed or new, and the files of
 * the base it deletes or renames `to` another path.
 */
function changedPaths(git: Git, base: string): { present: string[]; gone: { path: string; to?: string }[]; untracked: Set<string> } {
  const untracked = new Set(git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean));
  const present = new Set(untracked);
  const left = new Map<string, string | undefined>();
  const fields = git(["diff", "--name-status", "-z", "-M", base]).split("\0").filter(Boolean);
  for (let at = 0; at < fields.length; ) {
    const status = fields[at++] ?? "";
    const path = fields[at++] ?? "";
    if (status.startsWith("R") || status.startsWith("C")) {
      const to = fields[at++] ?? "";
      present.add(to);
      if (status.startsWith("R")) left.set(path, to);
    } else if (status === "D") left.set(path, undefined);
    else present.add(path);
  }
  const gone = [...left]
    .filter(([path]) => !present.has(path))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, to]) => ({ path, ...(to ? { to } : {}) }));
  return { present: [...present], gone, untracked };
}

/** What the check reads of one change. */
export interface Reading {
  /** The upstream commit the fork carries in the working copy. */
  carried: string;
  /** The one the change's base names, or none. A change that moves it is an upstream merge. */
  carriedAtBase: string | undefined;
  /** How many upstream code files the change touches. */
  touched: number;
  /** Each of them that carries more fork lines than the budget and than at the base. */
  grown: { path: string; lines: number; atBase: number }[];
  /** Each file upstream has that the change deletes, or renames `to` another path. */
  gone: { path: string; to?: string }[];
  /** What git said when upstream's commit could not be read, so nothing was counted. */
  unread?: string;
  /** The change's branch, when it was open when the check began. */
  openWork?: string;
  /** How many lines the change adds to the list of that work. */
  openWorkGained: number;
}

/**
 * The change from `base` to the working copy at `root`, on `branch`, read
 * against the upstream commit each side carries.
 */
export function readChange(
  root: string,
  base: string,
  { remote, branch = "" }: { remote?: string; branch?: string } = {},
): Reading {
  const git = gitAt(root);
  const carried = carriedCommit(root);
  let carriedAtBase: string | undefined;
  try {
    carriedAtBase = carriedCommitIn(git(["show", `${base}:${UPSTREAM_SYNC}`]));
  } catch {
    // A base from before the fork recorded the commit names none.
  }
  const { present, gone, untracked } = changedPaths(git, base);
  const listed = readUpstreamFiles(root).paths;
  const code = present.filter((path) => listed.has(path) && isCodeFile(path)).sort();
  const open = existsSync(join(root, OPEN_WORK)) ? openWorkLines(readFileSync(join(root, OPEN_WORK), "utf8")) : new Set<string>();
  let openWorkGained = 0;
  try {
    const openAtBase = openWorkLines(git(["show", `${base}:${OPEN_WORK}`]));
    openWorkGained = [...open].filter((line) => !openAtBase.has(line)).length;
  } catch {
    // The change that begins the check writes the list, and a base from before it has none to compare with.
  }
  const reading: Reading = {
    carried,
    carriedAtBase,
    touched: code.length,
    grown: [],
    gone: [],
    openWorkGained,
    ...(branch && open.has(openWorkLine(branch)) ? { openWork: branch } : {}),
  };
  if (!code.length && !gone.length) return reading;
  try {
    return readUpstream(
      carried,
      (now) => {
        now.contents(code);
        const lines = forkLines(now.git, carried, code.filter((path) => !untracked.has(path)));
        for (const path of code)
          if (untracked.has(path) && now.tree.has(path)) lines.set(path, untrackedForkLines(now.git, carried, path));
        const atBase =
          carriedAtBase === carried
            ? forkLines(now.git, carried, code, base)
            : carriedAtBase
              ? readUpstream(
                  carriedAtBase,
                  (was) => {
                    was.contents(code);
                    return forkLines(was.git, carriedAtBase, code, base);
                  },
                  { root, remote },
                )
              : new Map<string, number>();
        return {
          ...reading,
          grown: code
            .map((path) => ({ path, lines: lines.get(path) ?? 0, atBase: atBase.get(path) ?? 0 }))
            .filter((file) => file.lines > FORK_HOOK_BUDGET && file.lines > file.atBase),
          gone: gone.filter(({ path }) => now.tree.has(path)),
        };
      },
      { root, remote },
    );
  } catch (error) {
    if (!(error instanceof UpstreamUnread)) throw error;
    return { ...reading, unread: error.message };
  }
}

const isMerge = (reading: Reading): boolean => reading.carriedAtBase !== reading.carried;

/** Whether what the change grew is only listed: an upstream merge, or work open when the check began. */
const isListed = (reading: Reading): boolean => isMerge(reading) || reading.openWork !== undefined;

const unreadLine = ({ carried, unread }: Reading): string =>
  `fork_pathway_check: could not read upstream's commit ${carried.slice(0, 10)} (${unread}), so the fork's lines in upstream's files were not counted`;

/**
 * One refusal per file, each naming what passes. An upstream merge and work
 * open when the check began are refused nothing but an addition to the list
 * of that work.
 */
export function pathwayProblems(reading: Reading): string[] {
  const gained = reading.openWorkGained
    ? [
        `${OPEN_WORK}: the change adds ${reading.openWorkGained} line(s). The list names the work open when the check began and only shrinks; a new change keeps its fork lines within the budget instead.`,
      ]
    : [];
  if (isListed(reading)) return gained;
  if (reading.unread !== undefined)
    return [
      ...gained,
      `${unreadLine(reading)}. Run the check again once upstream answers, or fetch that commit into this clone.`,
    ];
  return [
    ...gained,
    ...reading.grown.map(
      ({ path, lines, atBase }) =>
        `${path}: ${lines} fork lines (added or removed against upstream's copy), ${lines - atBase} more than the ${atBase} at the change's base, and over the budget of ${FORK_HOOK_BUDGET}. Move what the change adds into a fork_ file, such as ${forkPath(path)}, and call it from one line here; new types go there too (a field on one of upstream's interfaces by module augmentation), and upstream's own lines and comments stay as they are.`,
    ),
    ...reading.gone.map(
      ({ path, to }) =>
        `${path}: upstream has this file and the change ${to ? `moves it to ${to}` : "deletes it"}. Leave it where upstream put it; the fork's own code goes in a fork_ file, such as ${forkPath(path)}.`,
    ),
  ];
}

/** What a run says beside its refusals: its count when it passes, and what a change that is only listed grew. */
export function pathwayLines(reading: Reading): string[] {
  const { carried, carriedAtBase, touched, grown, gone } = reading;
  if (!isListed(reading))
    return pathwayProblems(reading).length
      ? []
      : [
          `fork_pathway_check: ${touched} upstream code file(s) changed, none grown past the budget of ${FORK_HOOK_BUDGET} fork lines, and no upstream file deleted or moved`,
        ];
  const lines = [
    isMerge(reading)
      ? `fork_pathway_check: the change moves the upstream commit the fork carries from ${carriedAtBase?.slice(0, 10) ?? "none"} to ${carried.slice(0, 10)}, so it is an upstream merge: what grew is listed and nothing is refused`
      : `fork_pathway_check: the branch ${reading.openWork} was open when the check began, so what its change grew is listed and nothing is refused`,
  ];
  if (reading.unread !== undefined) return [...lines, `${unreadLine(reading)} and nothing is listed`];
  const most = [...grown].sort((a, b) => b.lines - b.atBase - (a.lines - a.atBase)).slice(0, MERGE_LISTING);
  lines.push(
    `fork_pathway_check: ${grown.length} of the ${touched} upstream code file(s) it touches carry more fork lines than the budget of ${FORK_HOOK_BUDGET} and than at the base${
      grown.length > most.length ? `; the ${most.length} that grew most` : ""
    }`,
    ...most.map(({ path, lines: now, atBase }) => `  ${path}: ${now} fork lines, ${atBase} at the base`),
  );
  if (gone.length)
    lines.push(
      `fork_pathway_check: it deletes or moves ${gone.length} file(s) upstream still has: ${gone
        .slice(0, MERGE_LISTING)
        .map(({ path }) => path)
        .join(", ")}${gone.length > MERGE_LISTING ? ", ..." : ""}`,
    );
  return lines;
}

/** Each upstream code file that carries fork lines in the working copy at `root`, heaviest first, and how many code files upstream has. */
export function listForkLines(root: string, remote?: string): { files: [string, number][]; of: number } {
  const carried = carriedCommit(root);
  const code = [...readUpstreamFiles(root).paths].filter(isCodeFile);
  const files = readUpstream(
    carried,
    (upstream) => {
      upstream.contents(code);
      return [...forkLines(upstream.git, carried, code)];
    },
    { root, remote },
  );
  return {
    files: files.filter(([, lines]) => lines > 0).sort(([pathA, a], [pathB, b]) => b - a || (pathA < pathB ? -1 : 1)),
    of: code.length,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  if (process.argv.includes("--list")) {
    try {
      const { files, of } = listForkLines(root);
      for (const [path, lines] of files) console.log(`${lines}\t${path}`);
      const over = files.filter(([, lines]) => lines > FORK_HOOK_BUDGET).length;
      console.log(
        `fork_pathway_check: ${files.length} of upstream's ${of} code files carry fork lines, ${over} of them more than the budget of ${FORK_HOOK_BUDGET}`,
      );
    } catch (error) {
      if (!(error instanceof UpstreamUnread)) throw error;
      printErrors([`fork_pathway_check: could not read upstream's commit (${error.message}), so there is nothing to list`], { title: "Fork pathway" });
      process.exit(1);
    }
  } else {
    const reading = readChange(root, process.env.CHANGE_BASE || baseRef(root), { branch: changeBranch(root) });
    for (const line of pathwayLines(reading)) console.log(line);
    const problems = pathwayProblems(reading);
    printErrors(problems, { title: "Fork pathway" });
    if (problems.length) process.exit(1);
  }
}
