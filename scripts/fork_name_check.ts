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
 * names, fetching only that commit's trees when the clone lacks it; with no
 * way to read it, the list of upstream's code files stands in and a line
 * says so. Plain Node type stripping, no install.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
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
];

/** Names a loader, a manifest or a picture's format fixes. */
const FIXED_NAME = /^(?:index\.(?:ts|tsx|js)|panel\.tsx|manifest\.json)$|\.(?:png|svg|icns|ico|webp|jpe?g|gif|woff2?|ttf)$/;

/** Whether a file added by a branch may keep a name without the prefix. */
export function mayKeepName(path: string): boolean {
  if (path.split("/").some((part) => part.startsWith("fork_"))) return true;
  if (RECORD_FOLDERS.some((folder) => path.startsWith(folder))) return true;
  if (/\.generated\.|\/generated\//.test(path)) return true;
  return FIXED_NAME.test(basename(path));
}

/** One refusal per added file that upstream lacks and that must carry the prefix, naming its new name and the command. */
export function newFileProblems(added: readonly string[], upstream: ReadonlySet<string>): string[] {
  return added
    .filter((path) => !upstream.has(path) && !mayKeepName(path))
    .map(
      (path) =>
        `${path} is a file the fork adds, so its name starts with fork_: ${forkPath(path)}. Rename it with: node scripts/fork_rename.ts ${path}`,
    );
}

const git = (args: string[]): string =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });

/** The files the branch adds since `base`, committed or not; a rename is not an addition. */
export function addedFiles(base: string): string[] {
  const committed = git(["diff", "--name-only", "--diff-filter=A", base]).split("\n");
  const untracked = git(["ls-files", "--others", "--exclude-standard"]).split("\n");
  return [...new Set([...committed, ...untracked])].filter((path) => path && existsSync(path));
}

/** Upstream's files at the carried commit, or why they could not be read and the code-file list instead. */
export function upstreamFiles(): { files: Set<string>; unread?: string } {
  const commit = carriedCommit(".");
  const read = () => new Set(git(["ls-tree", "-r", "--name-only", commit]).split("\n").filter(Boolean));
  try {
    return { files: read() };
  } catch {
    // Trees only: no file contents come down.
    const remote = (() => {
      try {
        return git(["remote", "get-url", "upstream"]).trim();
      } catch {
        return "https://github.com/infinitary-labs/infinitary-apps.git";
      }
    })();
    try {
      git(["fetch", "--quiet", "--depth=1", "--filter=blob:none", remote, commit]);
      return { files: read() };
    } catch (error) {
      const said = String((error as { stderr?: string }).stderr || error).split("\n")[0] ?? "";
      return { files: new Set(readUpstreamFiles(".").paths), unread: said };
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.chdir(dirname(dirname(fileURLToPath(import.meta.url))));
  const base = process.env.CHANGE_BASE || baseRef();
  const added = addedFiles(base);
  const { files, unread } = upstreamFiles();
  if (unread) console.log(`fork_name_check: could not read upstream's tree (${unread}), so only its code files count as upstream's`);
  const problems = newFileProblems(added, files);
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exit(1);
  console.log(`fork_name_check: ${added.length} added file(s), none to rename`);
}
