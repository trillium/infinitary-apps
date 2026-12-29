import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeGit } from "./git.mjs";

/**
 * Teaches rerere the resolutions of past merges, as git's own contrib rerere-train does: replay
 * each merge in a scratch worktree, let rerere record the conflict, then take the merge's
 * committed result and let rerere record the resolution. The cache is rr-cache in the shared git
 * folder, so every worktree of the repository reuses it. A merge learned once is not replayed again.
 */
export function train({ git, commits, log }) {
  const common = git.out(["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim();
  const ledger = join(common, "merge-helper-trained");
  const done = new Set(existsSync(ledger) ? readFileSync(ledger, "utf8").split("\n").filter(Boolean) : []);
  const todo = [];
  for (const c of commits) {
    const full = git(["rev-parse", "--verify", "-q", `${c}^{commit}`]);
    if (full.status !== 0) {
      log(`train: ${c} is not in this repository; skipped`);
      continue;
    }
    const sha = full.stdout.trim();
    const parents = git.out(["rev-list", "--parents", "-n", "1", sha]).trim().split(" ").slice(1);
    if (parents.length !== 2) {
      log(`train: ${c} is not a two-parent merge; skipped`);
      continue;
    }
    if (!done.has(sha)) todo.push({ sha, parents });
  }
  if (todo.length === 0) return { learned: 0 };
  const dir = mkdtempSync(join(tmpdir(), "merge-helper-train-"));
  git.out(["worktree", "add", "--detach", "-q", dir, "HEAD"]);
  const w = makeGit(dir);
  let learned = 0;
  try {
    for (const { sha, parents } of todo) {
      w(["reset", "-q", "--hard"]);
      w.out(["checkout", "-q", "--detach", parents[0]]);
      const flags = ["-c", "rerere.enabled=true", "-c", "merge.conflictStyle=diff3"];
      const merged = w([...flags, "merge", "--no-commit", "--no-ff", parents[1]]);
      if (merged.status !== 0 && w.lines(["diff", "--name-only", "--diff-filter=U"]).length > 0) {
        w([...flags, "rerere"]);
        w.out(["checkout", "-q", sha, "--", "."]);
        w([...flags, "rerere"]);
        learned++;
        log(`train: learned ${sha.slice(0, 10)}`);
      } else log(`train: ${sha.slice(0, 10)} replays without conflicts`);
      w(["merge", "--abort"]);
      w(["reset", "-q", "--hard"]);
      done.add(sha);
    }
  } finally {
    git(["worktree", "remove", "--force", dir]);
    rmSync(dir, { recursive: true, force: true });
    writeFileSync(ledger, `${[...done].join("\n")}\n`);
  }
  return { learned };
}

/**
 * The merges to learn from: the ones named in train-commits.txt, then merge commits whose second
 * parent is upstream history and first parent is not (an upstream merge into the fork), skipping record merges that change no file, newest first, up to `limit`.
 */
export function trainingCommits({ git, listed, upstream, limit = 25 }) {
  const found = git(["rev-list", "--merges", "--parents", "HEAD"]).stdout.split("\n").filter(Boolean);
  const auto = [];
  for (const row of found) {
    const [sha, p1, p2, ...rest] = row.split(" ");
    if (!p2 || rest.length > 0) continue;
    const upstreamHistory = (c) => git(["merge-base", "--is-ancestor", c, upstream]).status === 0;
    if (!upstreamHistory(p2) || upstreamHistory(p1)) continue;
    // The `merge -s ours` record commit the helper makes each night keeps its first parent's tree; replaying it teaches rerere to take the fork's side everywhere.
    if (git.out(["rev-parse", `${sha}^{tree}`]).trim() === git.out(["rev-parse", `${p1}^{tree}`]).trim()) continue;
    auto.push(sha);
    if (auto.length >= limit) break;
  }
  return [...new Set([...listed, ...auto])];
}
