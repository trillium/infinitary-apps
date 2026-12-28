import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * What `pnpm check:changed` keeps of its last pass, and how it tells that a
 * rebase brought in only others' changes since (INF-8949 fix 1;
 * docs/testing.md, "After a rebase").
 *
 * A pass is kept as a commit whose tree is the working copy it checked,
 * uncommitted and untracked files included, and whose first parent is the base
 * it checked against. Its second parent is the commit HEAD was at, whose
 * commits the release-notes step read; a pass with no commit since its base
 * has none, since that step waited. The ref lives under `refs/worktree/`, so
 * each working copy of one repository keeps its own, and it keeps every one of
 * those commits from git's garbage collection.
 */
export const PROOF_REF = "refs/worktree/check-changed-proof";

const git = (args: string[], cwd?: string, env?: NodeJS.ProcessEnv) =>
  execFileSync("git", args, {
    cwd,
    env: env ? { ...process.env, ...env } : undefined,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

const lines = (text: string) => text.split("\n").filter(Boolean);

/**
 * The tree of the working copy as it stands, built in a copy of the index so
 * the person's staging is left alone. The copy keeps the index's file stamps,
 * so git hashes only the files that changed since.
 */
export function workingTree(cwd?: string): string {
  const scratch = mkdtempSync(join(tmpdir(), "check-changed-index-"));
  try {
    const index = join(scratch, "index");
    const own = resolve(cwd ?? ".", git(["rev-parse", "--git-path", "index"], cwd));
    if (existsSync(own)) copyFileSync(own, index);
    const env = { GIT_INDEX_FILE: index };
    if (!existsSync(own)) git(["read-tree", "HEAD"], cwd, env);
    // Some machines put a git guard on PATH that refuses a bare `git add --all`
    // unless GIT_ALLOW_BARE_ADD is set on that one command. This add stages
    // only the scratch copy, never the person's index.
    git(["add", "--all"], cwd, { ...env, GIT_ALLOW_BARE_ADD: "1" });
    return git(["write-tree"], cwd, env);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Keep a pass: the working copy's tree, on top of the base it was checked
 * against and the commit HEAD was at. `check:changed` keeps only a pass whose
 * release-notes step ran on HEAD's commits or still held for them, so HEAD is
 * what that step read. A caller that waits passes the HEAD it read beside the
 * tree: one read at the end would keep a commit made during the run as read,
 * though the step waited or read the one before.
 */
export function recordProof(
  base: string,
  tree = workingTree(),
  cwd?: string,
  head = git(["rev-parse", "HEAD"], cwd),
): string {
  const parents = head === base ? ["-p", base] : ["-p", base, "-p", head];
  const proof = git(["commit-tree", tree, ...parents, "-m", "check:changed passed"], cwd);
  git(["update-ref", PROOF_REF, proof], cwd);
  return proof;
}

/**
 * Why the release-notes step runs again though the rest of a pass stands:
 * `unread` when the pass names no commit it read, as before the branch's first
 * commit, when the step waited; `changed` when the branch's commits hold other
 * files than the ones it read.
 */
export type NotesRecheck = "unread" | "changed";

export type Recheck =
  | { kind: "full"; reason: string }
  | {
      kind: "rebase";
      /** The pass this re-check stands on. */
      proof: string;
      /** False when the base did not move since the pass, so neither did the working copy. */
      moved: boolean;
      /** The branch's own changed files whose content the rebase changed. */
      changed: string[];
      /** Undefined while the pass's release-notes step still holds for HEAD, or while it waits again. */
      notes: NotesRecheck | undefined;
    };

/**
 * Whether the pass kept in `PROOF_REF` still proves the working copy, apart
 * from what a rebase onto `base` brought in.
 *
 * The rebase brought in only others' changes when the working copy is exactly
 * what git's own merge makes of the pass's changes on top of the new base: no
 * conflict, no resolution of one's own, no edit since. Then only the branch's
 * own files whose content that merge changed need their checks again, with
 * the typecheck for the files that import what the rebase changed.
 */
export function rebaseRecheck(
  base: string,
  tree = workingTree(),
  cwd?: string,
  head = git(["rev-parse", "HEAD"], cwd),
): Recheck {
  let proof: string;
  try {
    proof = git(["rev-parse", "--verify", "--quiet", `${PROOF_REF}^{commit}`], cwd);
  } catch {
    return { kind: "full", reason: "this working copy has no earlier pass" };
  }
  const provenBase = git(["rev-parse", `${proof}^1`], cwd);
  const provenTree = git(["rev-parse", `${proof}^{tree}`], cwd);
  let merged: string;
  try {
    // Exit status 1 is a conflict; it throws, as any other failure does.
    merged = lines(
      git(["merge-tree", "--write-tree", "--no-messages", `--merge-base=${provenBase}`, base, proof], cwd),
    )[0] ?? "";
  } catch {
    return { kind: "full", reason: "the earlier pass's changes do not merge cleanly onto this base" };
  }
  if (merged !== tree)
    return { kind: "full", reason: "the working copy differs from the earlier pass's changes on this base" };
  const own = new Set(lines(git(["diff", "--name-only", "--no-renames", "--diff-filter=ACMR", base, tree], cwd)));
  const changed = lines(git(["diff", "--name-only", "--no-renames", provenTree, tree], cwd)).filter((file) =>
    own.has(file),
  );
  const moved = base !== provenBase;
  return { kind: "rebase", proof, moved, changed, notes: notesRecheck(proof, provenTree, base, tree, head, moved, cwd) };
}

/**
 * Whether the pass's release-notes step still holds for HEAD. That step reads
 * the branch's commits from the base, beside the ledger in the working copy,
 * so the working copy matching the pass is not enough.
 */
function notesRecheck(
  proof: string,
  provenTree: string,
  base: string,
  tree: string,
  head: string,
  moved: boolean,
  cwd?: string,
): NotesRecheck | undefined {
  // With no commit since the base the step waits again.
  if (head === base) return undefined;
  const read = git(["log", "-1", "--format=%P", proof], cwd).split(" ")[1];
  if (!read) return "unread";
  const readTree = git(["rev-parse", `${read}^{tree}`], cwd);
  const headTree = git(["rev-parse", `${head}^{tree}`], cwd);
  // On the same base and working copy, HEAD's files are the step's only other input.
  if (!moved) return readTree === headTree ? undefined : "changed";
  // A clean rebase carries the commits as it carried the working copy only
  // when neither the pass nor now held anything uncommitted.
  return readTree === provenTree && headTree === tree ? undefined : "changed";
}
