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
 * working copy, whose shallow state and remotes every worktree shares
 * (`readUpstream`, which the pathway check reads upstream's files through
 * too); with no way to read it, the list of upstream's code files stands in
 * and a line says so. Plain Node type stripping, no install.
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

const git = (args: string[], cwd = ".", input?: string, env?: NodeJS.ProcessEnv): string =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    ...(input === undefined ? {} : { input }),
    ...(env ? { env } : {}),
  });

/** The files the branch adds since `base`, committed or not; a rename is not an addition. */
export function addedFiles(base: string): string[] {
  const committed = git(["diff", "--name-only", "--diff-filter=A", base]).split("\n");
  const untracked = git(["ls-files", "--others", "--exclude-standard"]).split("\n");
  return [...new Set([...committed, ...untracked])].filter((path) => path && existsSync(path));
}

/** Upstream's commit could not be read: what git said, on one line. */
export class UpstreamUnread extends Error {}

/** Upstream's commit as a clone reads it. */
export interface Upstream {
  /** git in the clone, reading upstream's objects beside the clone's own; `input` is its standard input. */
  git: (args: string[], input?: string) => string;
  /** Each file upstream has at the commit, with its blob. */
  tree: ReadonlyMap<string, string>;
  /** Brings in the contents of these files, which a throwaway repository starts without. */
  contents: (paths: Iterable<string>) => void;
}

/**
 * Runs `read` over upstream's `commit`, as the clone at `root` reads it. A
 * clone that holds the commit reads its own objects. One that lacks it, as a
 * fork that squash-merges upstream does unless it fetched a branch carrying
 * the commit, gets the commit's trees in a throwaway repository whose objects
 * git reads beside the clone's own, and the contents of only the files `read`
 * asks for: a fetch into the clone itself would make it shallow, and every
 * worktree shares that state and its remotes. Throws `UpstreamUnread` when
 * upstream does not answer.
 */
export function readUpstream<T>(
  commit: string,
  read: (upstream: Upstream) => T,
  { root = ".", remote }: { root?: string; remote?: string } = {},
): T {
  const treeOf = (run: Upstream["git"]): Map<string, string> =>
    new Map(
      run(["ls-tree", "-r", "-z", commit])
        .split("\0")
        .filter(Boolean)
        .flatMap((row): [string, string][] => {
          const [entry = "", path = ""] = row.split("\t");
          const [, type, blob = ""] = entry.split(" ");
          // A submodule's entry names a commit of another repository, which has no contents here.
          return type === "blob" ? [[path, blob]] : [];
        }),
    );
  const own: Upstream["git"] = (args, input) => git(args, root, input);
  let held = true;
  try {
    own(["cat-file", "-e", `${commit}^{tree}`]);
  } catch {
    held = false;
  }
  if (held) return read({ git: own, tree: treeOf(own), contents: () => {} });
  const scratch = mkdtempSync(join(tmpdir(), "fork-upstream-"));
  const answered = <R>(fetch: () => R): R => {
    try {
      return fetch();
    } catch (error) {
      throw new UpstreamUnread(String((error as { stderr?: string }).stderr || error).split("\n")[0] ?? "");
    }
  };
  try {
    const from =
      remote ??
      (() => {
        try {
          return git(["remote", "get-url", "upstream"], root).trim();
        } catch {
          return "https://github.com/infinitary-labs/infinitary-apps.git";
        }
      })();
    const env = { ...process.env, GIT_ALTERNATE_OBJECT_DIRECTORIES: join(scratch, "objects") };
    const both: Upstream["git"] = (args, input) => git(args, root, input, env);
    const tree = answered(() => {
      git(["init", "--quiet", "--bare", scratch]);
      git(["fetch", "--quiet", "--depth=1", "--filter=blob:none", from, commit], scratch);
      return treeOf(both);
    });
    const contents: Upstream["contents"] = (paths) => {
      const blobs = [...new Set([...paths].flatMap((path) => tree.get(path) ?? []))];
      if (!blobs.length) return;
      answered(() => {
        // A file the fork left as upstream has it is already in the clone, under the same blob.
        const missing = both(["cat-file", "--batch-check"], `${blobs.join("\n")}\n`)
          .split("\n")
          .filter((line) => line.endsWith(" missing"))
          .map((line) => line.split(" ")[0]);
        if (missing.length)
          git(
            ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--stdin", from],
            scratch,
            `${missing.join("\n")}\n`,
          );
      });
    };
    return read({ git: both, tree, contents });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Upstream's files at `commit`, or why they could not be read and the code-file list instead. */
export function upstreamFiles(commit = carriedCommit("."), remote?: string): { files: Set<string>; unread?: string } {
  try {
    return { files: readUpstream(commit, ({ tree }) => new Set(tree.keys()), { remote }) };
  } catch (error) {
    if (!(error instanceof UpstreamUnread)) throw error;
    return { files: new Set(readUpstreamFiles(".").paths), unread: error.message };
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
