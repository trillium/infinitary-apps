/**
 * The new-file name check (.capabilities/fork-prefix-names.md): a file a
 * branch adds that upstream's tree lacks starts with `fork_`, unless it is a
 * record or a name something else fixes. The captain's words: "I think that
 * we should make a code change to all of our fork additions that we should
 * name them explicitly with the fork prefix".
 *
 *   node scripts/fork_name_check.ts      reads the branch's base from CHANGE_BASE, else its merge base with main
 *
 * Upstream's tree is read at the commit `.capabilities/upstream-sync.md`
 * names, and only when an added file lacks the prefix. A clone that lacks the
 * commit gets its trees fetched into a throwaway repository, never into the
 * working copy, whose shallow state and remotes every worktree shares; with no
 * way to read it, the list of upstream's code files stands in and a line
 * says so. Plain Node type stripping, no install.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { baseRef } from "./check-changed.ts";
import { forkPath } from "./fork_rename.ts";
import { carriedCommit, readUpstreamFiles } from "./upstream-files.ts";

/** Folders whose files are records or whose names are wire ids, never renamed. */
export const RECORD_FOLDERS: readonly string[] = [
  "release-notes/",
  "src/shared/contract-changes/",
  "src/core/prompts/contract-revisions/",
  ".capabilities/",
  ".pr-evidence/",
  "src/shared/i18n/messages/",
  "resources/axi-bin/",
  "android/",
  // A step's name is its import name and fixes its place in the saved order, and the order check refuses an underscore.
  "src/core/storage/migration-steps/",
];

/** Names a loader or a manifest fixes. */
const FIXED_NAME = /^(?:index\.(?:ts|tsx|js)|panel\.tsx|manifest\.json)$/;

/** Whether a file added by a branch may keep a name without the prefix. */
export function mayKeepName(path: string): boolean {
  if (path.split("/").some((part) => part.startsWith("fork_"))) return true;
  if (RECORD_FOLDERS.some((folder) => path.startsWith(folder))) return true;
  if (/\.generated\.|\/generated\//.test(path)) return true;
  // Xcode's asset catalog looks for these exact names (an app icon set's Contents.json, its pictures).
  if (/\.xcassets\//.test(path)) return true;
  return FIXED_NAME.test(basename(path));
}

/** One refusal per added file that upstream lacks and that must carry the prefix, naming its new name and the command. */
export function newFileProblems(added: readonly string[], upstream: () => ReadonlySet<string>): string[] {
  const unnamed = added.filter((path) => !mayKeepName(path));
  if (!unnamed.length) return [];
  const had = upstream();
  return unnamed
    .filter((path) => !had.has(path))
    .map(
      (path) =>
        `${path} is a file the fork adds, so its name starts with fork_: ${forkPath(path)}. Rename it with: node scripts/fork_rename.ts ${path}`,
    );
}

const git = (args: string[], cwd = "."): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });

/** The files the branch adds since `base`, committed or not; a rename is not an addition. */
export function addedFiles(base: string): string[] {
  const committed = git(["diff", "--name-only", "--diff-filter=A", base]).split("\n");
  const untracked = git(["ls-files", "--others", "--exclude-standard"]).split("\n");
  return [...new Set([...committed, ...untracked])].filter((path) => path && existsSync(path));
}

const treeOf = (commit: string, gitDir: string): Set<string> =>
  new Set(git(["--git-dir", gitDir, "ls-tree", "-r", "--name-only", commit]).split("\n").filter(Boolean));

/** Upstream's files at `commit`, or why they could not be read and the code-file list instead. */
export function upstreamFiles(commit = carriedCommit("."), remote?: string): { files: Set<string>; unread?: string } {
  try {
    return { files: treeOf(commit, git(["rev-parse", "--git-dir"]).trim()) };
  } catch {
    // A fork squash-merges upstream, so a clone has the commit only if it fetched a branch carrying it.
    // Trees only, into a repository of its own: a fetch here would make the shared clone shallow.
    const scratch = mkdtempSync(join(tmpdir(), "fork-name-check-"));
    try {
      git(["init", "--quiet", "--bare", scratch]);
      const from =
        remote ??
        (() => {
          try {
            return git(["remote", "get-url", "upstream"]).trim();
          } catch {
            return "https://github.com/infinitary-labs/infinitary-apps.git";
          }
        })();
      git(["fetch", "--quiet", "--depth=1", "--filter=blob:none", from, commit], scratch);
      return { files: treeOf(commit, scratch) };
    } catch (error) {
      const said = String((error as { stderr?: string }).stderr || error).split("\n")[0] ?? "";
      return { files: new Set(readUpstreamFiles(".").paths), unread: said };
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.chdir(dirname(dirname(fileURLToPath(import.meta.url))));
  const base = process.env.CHANGE_BASE || baseRef();
  const added = addedFiles(base);
  const problems = newFileProblems(added, () => {
    const { files, unread } = upstreamFiles();
    if (unread) console.log(`fork_name_check: could not read upstream's tree (${unread}), so only its code files count as upstream's`);
    return files;
  });
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exit(1);
  console.log(`fork_name_check: ${added.length} added file(s), none to rename`);
}
