import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { recheckSteps } from "../scripts/check-changed.ts";
import { rebaseRecheck, recordProof, workingTree } from "../scripts/rebase-recheck.ts";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * INF-8949 fix 1, the captain's pick "Start the checked fixes": after a rebase
 * brings in only others' changes, `pnpm check:changed` re-runs only the checks
 * for files whose content or imports it changed, and that counts as the push's
 * proof. Each case drives real git in a scratch repository shaped like this
 * project: a branch's own module and test, and a batch merged to main meanwhile.
 */
function repository() {
  const dir = scratchDir("infinitary-rebase-recheck-");
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: dir,
      // The fixture's commits stage this whole scratch repository, which a
      // bare-add guard on the machine's search path refuses without the
      // variable.
      env: { ...process.env, GIT_ALLOW_BARE_ADD: "1" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  const commit = (message: string) => {
    git("add", "--all");
    git("commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  write(
    "src/core/batches/line.ts",
    'export const rebuildLimit = 3;\n\nexport function practice() {\n  return "batch";\n}\n',
  );
  write("src/shared/ipc.ts", "export const CONTRACT_MAJOR = 41;\n");
  write("docs/testing.md", "# Testing\n\nThe swept batch.\n\nA pushed branch.\n");
  const start = commit("chore: start");
  git("checkout", "-q", "-b", "work");
  write(
    "src/core/batches/line.ts",
    'export const rebuildLimit = 4;\n\nexport function practice() {\n  return "batch";\n}\n',
  );
  write("src/core/batches/line.test.ts", 'import { rebuildLimit } from "./line";\n');
  commit("fix(batches): allow one more rebuild");
  // The pass a crewmate's check:changed keeps before the batch merges.
  recordProof(start, workingTree(dir), dir);
  return { dir, git, write, commit, start };
}

/** Main moves on under the branch, then the branch rebases onto it. */
function rebaseOnto(repo: ReturnType<typeof repository>, edit: () => void) {
  repo.git("checkout", "-q", "main");
  edit();
  const main = repo.commit("feat: a batch's change");
  repo.git("checkout", "-q", "work");
  repo.git("rebase", "-q", "main");
  return main;
}

describe("check:changed after a rebase", () => {
  it("re-runs only the typecheck when the rebase changed none of the branch's files", () => {
    const repo = repository();
    const main = rebaseOnto(repo, () =>
      repo.write("src/shared/ipc.ts", "export const CONTRACT_MAJOR = 42;\n"),
    );
    const recheck = rebaseRecheck(main, workingTree(repo.dir), repo.dir);
    expect(recheck).toMatchObject({ kind: "rebase", moved: true, changed: [], notes: undefined });
    expect(recheck.kind === "rebase" && recheckSteps(recheck)).toBe("typecheck");
  });

  it("gives a branch's file the full check when the rebase merged others' edits into it", () => {
    const repo = repository();
    const main = rebaseOnto(repo, () =>
      repo.write(
        "src/core/batches/line.ts",
        'export const rebuildLimit = 3;\n\nexport function practice() {\n  return "practice";\n}\n',
      ),
    );
    const recheck = rebaseRecheck(main, workingTree(repo.dir), repo.dir);
    expect(recheck).toMatchObject({
      kind: "rebase",
      moved: true,
      changed: ["src/core/batches/line.ts"],
    });
    expect(recheck.kind === "rebase" && recheckSteps(recheck)).toBe("full");
  });

  it("runs the full check after an edit of the branch's own since the pass", () => {
    const repo = repository();
    const main = rebaseOnto(repo, () =>
      repo.write("src/shared/ipc.ts", "export const CONTRACT_MAJOR = 42;\n"),
    );
    repo.write(
      "src/core/batches/line.test.ts",
      'import { practice, rebuildLimit } from "./line";\n',
    );
    expect(rebaseRecheck(main, workingTree(repo.dir), repo.dir).kind).toBe("full");
  });

  it("runs the full check after a rebase whose conflict the branch resolved", () => {
    const repo = repository();
    repo.git("checkout", "-q", "main");
    repo.write(
      "src/core/batches/line.ts",
      'export const rebuildLimit = 5;\n\nexport function practice() {\n  return "batch";\n}\n',
    );
    const main = repo.commit("fix(batches): a batch's own limit");
    repo.git("checkout", "-q", "work");
    expect(() => repo.git("rebase", "-q", "main")).toThrow();
    repo.write(
      "src/core/batches/line.ts",
      'export const rebuildLimit = 6;\n\nexport function practice() {\n  return "batch";\n}\n',
    );
    repo.git("add", "--all");
    // GIT_EDITOR outranks core.editor, so a shell that sets GIT_EDITOR=false
    // would fail the commit message step `rebase --continue` opens.
    execFileSync("git", ["rebase", "--continue"], {
      cwd: repo.dir,
      env: { ...process.env, GIT_EDITOR: "true" },
      stdio: "ignore",
    });
    expect(rebaseRecheck(main, workingTree(repo.dir), repo.dir)).toMatchObject({ kind: "full" });
  });

  it("lets the pass stand when nothing moved, but for the release-notes check of files committed since", () => {
    const repo = repository();
    repo.write("docs/testing.md", "# Testing\n\nThe swept batch.\n\nA pushed branch, rebased.\n");
    repo.write("release-notes/changes/batch-rebuild-limit.json", '{ "exclusions": [] }\n');
    recordProof(repo.start, workingTree(repo.dir), repo.dir);
    repo.commit("docs(testing): say a branch is rebased");
    const recheck = rebaseRecheck(repo.start, workingTree(repo.dir), repo.dir);
    // FORK-221: that check read the commit before this one, without the note.
    expect(recheck).toMatchObject({ kind: "rebase", moved: false, changed: [], notes: "changed" });
    expect(recheck.kind === "rebase" && recheckSteps(recheck)).toBe("none");
  });

  it("lets the whole pass stand when nothing moved and nothing was committed since", () => {
    const repo = repository();
    expect(rebaseRecheck(repo.start, workingTree(repo.dir), repo.dir)).toMatchObject({
      kind: "rebase",
      moved: false,
      changed: [],
      notes: undefined,
    });
  });

  // FORK-221: a pass before the branch's first commit skipped the release-notes
  // check, and the commit of the same files let that pass stand, so the check
  // never ran before the push.
  it("runs the release-notes check after the branch's first commit when the pass came before it", () => {
    const repo = repository();
    repo.git("checkout", "-q", "-b", "fresh", repo.start);
    repo.write("docs/testing.md", "# Testing\n\nThe swept batch.\n\nA pushed branch, rebased.\n");
    recordProof(repo.start, workingTree(repo.dir), repo.dir);
    // With no commit yet the check waits again.
    expect(rebaseRecheck(repo.start, workingTree(repo.dir), repo.dir)).toMatchObject({
      notes: undefined,
    });
    repo.commit("docs(testing): say a branch is rebased");
    const recheck = rebaseRecheck(repo.start, workingTree(repo.dir), repo.dir);
    expect(recheck).toMatchObject({ kind: "rebase", moved: false, changed: [], notes: "unread" });
    expect(recheck.kind === "rebase" && recheckSteps(recheck)).toBe("none");
  });

  // FORK-221's review: check:changed can wait for its place, so a commit made
  // meanwhile must not be kept as the commit its release-notes check read.
  it("keeps the HEAD read beside the working copy, not a commit made while the run waited", () => {
    const repo = repository();
    repo.git("checkout", "-q", "-b", "fresh", repo.start);
    repo.write("docs/testing.md", "# Testing\n\nThe swept batch.\n\nA pushed branch, rebased.\n");
    const tree = workingTree(repo.dir);
    const head = repo.git("rev-parse", "HEAD");
    repo.commit("docs(testing): say a branch is rebased");
    recordProof(repo.start, tree, repo.dir, head);
    expect(rebaseRecheck(repo.start, workingTree(repo.dir), repo.dir)).toMatchObject({
      kind: "rebase",
      moved: false,
      changed: [],
      notes: "unread",
    });
  });

  it("runs the release-notes check after a rebase when the pass held uncommitted files", () => {
    const repo = repository();
    repo.write(
      "src/core/batches/line.test.ts",
      'import { practice, rebuildLimit } from "./line";\n',
    );
    recordProof(repo.start, workingTree(repo.dir), repo.dir);
    repo.commit("test(batches): read the practice name");
    const main = rebaseOnto(repo, () =>
      repo.write("src/shared/ipc.ts", "export const CONTRACT_MAJOR = 42;\n"),
    );
    const recheck = rebaseRecheck(main, workingTree(repo.dir), repo.dir);
    expect(recheck).toMatchObject({ kind: "rebase", moved: true, changed: [], notes: "changed" });
    expect(recheck.kind === "rebase" && recheckSteps(recheck)).toBe("typecheck");
  });

  it("runs the full check in a working copy with no earlier pass", () => {
    const repo = repository();
    repo.git("update-ref", "-d", "refs/worktree/check-changed-proof");
    expect(rebaseRecheck(repo.start, workingTree(repo.dir), repo.dir)).toMatchObject({
      kind: "full",
    });
  });

  it("leaves the person's staging as it was", () => {
    const repo = repository();
    repo.write("docs/testing.md", "# Testing\n\nStaged words.\n");
    repo.git("add", "docs/testing.md");
    repo.write("docs/testing.md", "# Testing\n\nUnstaged words.\n");
    const before = repo.git("diff", "--cached", "--name-only");
    workingTree(repo.dir);
    expect(repo.git("diff", "--cached")).toContain("Staged words.");
    expect(repo.git("diff", "--cached", "--name-only")).toBe(before);
  });
});

/**
 * Some Macs put a git guard before git on the search path that refuses a bare
 * whole-tree add unless GIT_ALLOW_BARE_ADD is set on that command, and
 * check:changed and test:repeats read the working copy's tree with such an
 * add on a scratch index. The stand-in refuses by that guard's rule, then
 * runs the next git on the search path.
 */
const BARE_ADD_GUARD = `#!/bin/sh
if [ "$1" = add ] && [ -z "$GIT_ALLOW_BARE_ADD" ]; then
  for arg in "$@"; do
    case "$arg" in
      -A|--all|.|:|:/) echo "refused: bare 'git add $arg'" >&2; exit 1 ;;
    esac
  done
fi
PATH=\${PATH#*:} exec git "$@"
`;

describe("the working copy's tree behind a guard that refuses a bare git add", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("still holds the untracked files", () => {
    const repo = repository();
    repo.write("docs/guarded.md", "# Guarded\n");
    const guard = scratchDir("infinitary-bare-add-guard-");
    writeFileSync(join(guard, "git"), BARE_ADD_GUARD, { mode: 0o755 });
    vi.stubEnv("GIT_ALLOW_BARE_ADD", undefined);
    vi.stubEnv("PATH", `${guard}${delimiter}${process.env.PATH}`);
    const tree = workingTree(repo.dir);
    expect(repo.git("ls-tree", "-r", "--name-only", tree).split("\n")).toContain("docs/guarded.md");
  });
});
