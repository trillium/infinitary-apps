import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { waitCap } from "./helpers/loadClock.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

// Intent: the captain's ask for FORK-1337's kept-fix-clears part - the release job's settle step
// reads, for each kept fix with a pull request, whether it merged, adds its merge commit with
// app-switch.sh fix add, and while fork main still lacks a kept fix it builds nothing (exit 10)
// and names the fix and its pull request.

const BUDGET_MS = 60_000;
vi.setConfig({ testTimeout: BUDGET_MS });
// spawnSync holds the event loop, so the script carries the wall cap the budget gets (docs/test-cohorts.md, "Budgets").
const SCRIPT_MS = waitCap(BUDGET_MS);

const SETTLE = join(import.meta.dirname, "..", "scripts", "fork-settle-fixes.mjs");
const SWITCH = join(import.meta.dirname, "..", "scripts", "app-switch.sh");

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "t@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "t@example.invalid",
};
const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env: GIT_ENV }).trim();

/**
 * Stands in for `infinitary-forge-axi read` of a pull request, printing GitHub's shape (a status
 * line, then the body's fields indented). PULLS holds the answers by number; every read is logged.
 */
const FORGE = `#!/usr/bin/env node
const fs = require("node:fs");
const [verb, ...rest] = process.argv.slice(2);
const path = rest[rest.indexOf("--path") + 1];
fs.appendFileSync(process.env.STAND_IN_DIR + "/reads.log", path + "\\n");
const pulls = JSON.parse(fs.readFileSync(process.env.STAND_IN_DIR + "/pulls.json", "utf8"));
const m = /\\/pulls\\/(\\d+)$/.exec(path);
const p = verb === "read" && m && pulls[m[1]];
if (!p) { console.log("status: 404\\nok: false\\nbody:\\n  message: Not Found"); process.exit(0); }
console.log("status: 200\\nok: true\\nbody:\\n  merged: " + p.merged + "\\n  state: " + p.state + "\\n  merge_commit_sha: " + JSON.stringify(p.sha));
`;

function world() {
  const root = scratchDir("fork-settle-");
  const bare = join(root, "remote.git");
  execFileSync("git", ["init", "--bare", "-b", "main", bare]);
  const repo = join(root, "repo");
  execFileSync("git", ["clone", "-q", bare, repo], { env: GIT_ENV });
  writeFileSync(join(repo, "a.txt"), "one\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "base");
  git(repo, "push", "-q", "origin", "HEAD:main");
  const base = git(repo, "rev-parse", "HEAD");
  // The hotfix commit sits on the checkout only; the squash commit lands on the remote's main.
  git(repo, "checkout", "-q", "-b", "hotfix");
  writeFileSync(join(repo, "a.txt"), "one fixed\n");
  git(repo, "commit", "-qam", "fix");
  const hotfix = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "main");
  const merge = (() => {
    const other = join(root, "other");
    execFileSync("git", ["clone", "-q", bare, other], { env: GIT_ENV });
    writeFileSync(join(other, "a.txt"), "one fixed\n");
    git(other, "commit", "-qam", "fix (#322)");
    git(other, "push", "-q", "origin", "HEAD:main");
    return git(other, "rev-parse", "HEAD");
  })();
  const apps = join(root, "apps");
  mkdirSync(join(apps, ".switch"), { recursive: true });
  const stand = join(root, "stand");
  mkdirSync(stand);
  writeFileSync(join(stand, "forge"), FORGE);
  chmodSync(join(stand, "forge"), 0o755);
  const pulls = (value: Record<string, unknown>) =>
    writeFileSync(join(stand, "pulls.json"), JSON.stringify(value));
  pulls({});
  const fixes = (text: string) => writeFileSync(join(apps, ".switch/fixes"), text);
  const run = () =>
    spawnSync(
      process.execPath,
      [
        SETTLE,
        "--repo",
        repo,
        "--forge",
        join(stand, "forge"),
        "--app-switch",
        SWITCH,
        "--app-dir",
        apps,
        "--side-dir",
        join(root, "side"),
        "--data-dir",
        join(root, "data"),
      ],
      {
        encoding: "utf8",
        env: { ...GIT_ENV, STAND_IN_DIR: stand },
        timeout: SCRIPT_MS,
        killSignal: "SIGKILL",
      },
    );
  const reads = () =>
    existsSync(join(stand, "reads.log"))
      ? readFileSync(join(stand, "reads.log"), "utf8").trim().split("\n")
      : [];
  const kept = () => readFileSync(join(apps, ".switch/fixes"), "utf8");
  return { base, hotfix, merge, pulls, fixes, run, reads, kept };
}

describe("scripts/fork-settle-fixes.mjs", () => {
  it("adds the merge commit of a merged pull request to its fix, and the next run reads nothing", () => {
    const w = world();
    w.fixes(`fork-1159-false-too-long: ${w.hotfix} pr=322\n`);
    w.pulls({ "322": { merged: true, state: "closed", sha: w.merge } });
    const r = w.run();
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(w.kept()).toBe(`fork-1159-false-too-long: ${w.hotfix} pr=322 ${w.merge}\n`);
    expect(r.stdout).toContain("pull request 322 of the fix fork-1159-false-too-long merged");
    expect(w.reads()).toEqual(["/repos/trillium/infinitary-apps/pulls/322"]);
    const again = w.run();
    expect(again.status, again.stderr).toBe(0);
    expect(w.reads()).toHaveLength(1);
  });

  it("builds nothing while the pull request is open, and names the fix and the pull request", () => {
    const w = world();
    const line = `freeze: ${w.hotfix} pr=322\n`;
    w.fixes(line);
    w.pulls({ "322": { merged: false, state: "open", sha: null } });
    const r = w.run();
    expect(r.status, r.stderr + r.stdout).toBe(10);
    expect(r.stdout).toContain("freeze: pull request 322 has not merged: it must merge first");
    expect(w.kept()).toBe(line);
  });

  it("builds nothing, and names each case's own remedy, for a pull request closed without merging or a fix that keeps no pull request", () => {
    const w = world();
    w.fixes(`closed-one: ${w.hotfix} pr=7\nlone: ${w.hotfix}\n`);
    w.pulls({ "7": { merged: false, state: "closed", sha: null } });
    const r = w.run();
    expect(r.status, r.stderr + r.stdout).toBe(10);
    expect(r.stdout).toContain(
      "closed-one: pull request 7 was closed without merging: open a new pull request",
    );
    expect(r.stdout).toContain(
      "lone: keeps no pull request: record it with app-switch.sh fix add lone <hotfix commit> --pr <number>",
    );
  });

  it("stops with a failure, not a wait, when the pull request cannot be read", () => {
    const w = world();
    w.fixes(`freeze: ${w.hotfix} pr=999\n`);
    const r = w.run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("reading pull request 999");
  });

  it("settles a fix that main already carries without reading its pull request", () => {
    const w = world();
    w.fixes(`freeze: ${w.merge} pr=322\n`);
    const r = w.run();
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(w.reads()).toEqual([]);
  });

  it("does nothing with no fix kept", () => {
    const w = world();
    const r = w.run();
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("no fixes kept");
  });
});
