import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "./helpers/scratchDirs";

// Intent: the bug report "Fork pull requests open without their ledger entry", 24 failed runs on 24
// branches in a week, and its task's goal: `pnpm check:changed` runs the ledger's check, "so fork pull
// requests stop opening without their ledger entry". What that check accepts is held in .capabilities/test.

const root = resolve(__dirname, "..");
const ENTRY = ".capabilities/landed-commit-naming.md";
const HOLD = "135eb6fe-44c5-4911-9423-4e5d417f9968";

/** A branch with one uncommitted code change, in a project whose other checks all pass. */
function project({ ledger }: { ledger: boolean }) {
  const dir = scratchDir("infinitary-fork-ledger-check-");
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  const commit = (message: string) => {
    // A git guard on the search path may refuse a whole-tree add, so each path is named.
    git("add", "--", ".capabilities", "biome.json", "package.json", "scripts", "src");
    git("commit", "-q", "-m", message);
  };
  write("package.json", JSON.stringify({ scripts: { check: "" } }));
  write("biome.json", JSON.stringify({ files: { includes: ["src/**"] } }));
  // The other steps' scripts, which this test does not judge.
  for (const script of ["release-notes", "file-sizes", "phone-contract-flag", "typecheck"])
    write(`scripts/${script}.ts`, "");
  write("src/shared/i18n/messages/README.md", "No catalog.\n");
  write("src/core/pairing.ts", "export const pairing = 1;\n");
  write(".capabilities/README.md", "# Ledger\n");
  if (ledger)
    for (const file of [".capabilities/name-landed.mjs", ".capabilities/ledger.mjs", ENTRY])
      cpSync(join(root, file), join(dir, file));
  git("init", "-q", "-b", "main");
  // check:changed keeps a pass as a commit, so the repository itself holds the name git needs:
  // Linux runners have none, where a Mac makes one up.
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  commit("chore: start");
  git("checkout", "-q", "-b", "work");
  // An edit that keeps the file's length, made in the second git last wrote its index, is missing from
  // the pass check:changed keeps: scripts/rebase-recheck.ts copies the index, and the copy's newer time
  // stamp ends git's own second look at such a file.
  write("src/core/pairing.ts", "export const pairing = { version: 2 };\n");
  return {
    commit,
    editEntry: () => appendFileSync(join(dir, ENTRY), "\nPairing names its second version.\n"),
    check: () => {
      const run = spawnSync(process.execPath, [join(root, "scripts/check-changed.ts")], {
        cwd: dir,
        encoding: "utf8",
        // A hold makes the run ask the computer's load line nothing and start the project's own Biome.
        env: { ...process.env, INFINITARY_LOAD_HOLD: HOLD },
      });
      return { status: run.status, output: run.stdout + run.stderr };
    },
  };
}

describe("pnpm check:changed and the fork's ledger", () => {
  it("refuses a branch whose commits edit no entry, and passes it once they do", () => {
    const { check, commit, editEntry } = project({ ledger: true });
    commit("feat(pairing): name the second version");
    const without = check();
    expect(without.status, without.output).toBe(1);
    expect(without.output).toContain("it edits no entry in .capabilities");
    expect(without.output).toContain("check:changed: fork ledger failed");

    editEntry();
    commit("docs(fork): say what pairing does");
    const withEntry = check();
    expect(withEntry.status, withEntry.output).toBe(0);
    expect(withEntry.output).toContain(`its commit is named in ${ENTRY}`);
  }, 30_000);

  it("reads the branch's first commit after a pass that came before it", () => {
    const { check, commit } = project({ ledger: true });
    const before = check();
    expect(before.status, before.output).toBe(0);

    commit("feat(pairing): name the second version");
    const after = check();
    expect(after.output).toContain("the working copy is as the pass at");
    expect(after.status, after.output).toBe(1);
    expect(after.output).toContain("it edits no entry in .capabilities");
  }, 30_000);

  it("asks nothing of a project that keeps no ledger", () => {
    const { check, commit } = project({ ledger: false });
    commit("feat(pairing): name the second version");
    const run = check();
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain("fork ledger");
  }, 30_000);
});
