import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { hostEnv } from "../src/core/hostEnv";
import { loadYamlFile, type WorkflowStep, workflowString } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

const env = {
  ...hostEnv(),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Repository CI",
  GIT_AUTHOR_EMAIL: "ci@example.com",
  GIT_COMMITTER_NAME: "Repository CI",
  GIT_COMMITTER_EMAIL: "ci@example.com",
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();

describe("a self-hosted runner's kept journey history", () => {
  // A self-hosted Mac fetched main's whole history again for every journeys job, minutes on a
  // slow one: the runner keeps it beside its workspace, so a later job fetches only what is new.
  it("fetches only the commits the runner's kept history lacks, with a fresh checkout's refs", () => {
    const dir = scratchDir("infinitary-journey-kept-");
    const origin = join(dir, "infinitary-apps");
    git(dir, "init", "--quiet", "-b", "main", origin);
    const commit = (file: string, message: string) => {
      writeFileSync(join(origin, file), `${message}\n`);
      git(origin, "add", file);
      git(origin, "commit", "--quiet", "-m", message);
      return git(origin, "rev-parse", "HEAD");
    };
    const released = commit("app.txt", "Released app version");
    git(origin, "tag", "v0.8.20");
    const main = commit("app.txt", "Main app version");
    git(origin, "branch", "infinitary-batch/1310");
    git(origin, "branch", "infinitary-batch/1311");
    git(origin, "switch", "--quiet", "-c", "inf/journey-checkout");
    const source = commit("change.txt", "Requested journey version");
    git(origin, "switch", "--quiet", "main");

    const workflow = loadYamlFile(".github/workflows/journeys.yml") as {
      jobs: Record<string, { steps: WorkflowStep[] }>;
    };
    const step = workflow.jobs["affected-journeys"]?.steps.find(
      ({ name }) => name === "Check out the source with main, the batches and the comparison base",
    );
    if (!step?.run) throw new Error("the Mac journeys job has no narrow checkout step");
    const runnerRepo = join(dir, "runner work", "infinitary-apps");
    const workspace = join(runnerRepo, "infinitary-apps");
    // Beside the workspace folder, where the root checkout's clean does not reach (docs/testing.md).
    const kept = join(runnerRepo, "journey-history.git");
    const job = (sha: string, extraEnv: Record<string, string> = {}) => {
      const contexts = { github: { sha, token: "local-fixture" }, inputs: {} };
      const stepEnv = Object.fromEntries(
        Object.entries(step.env ?? {}).map(([key, value]) => [
          key,
          workflowString(value, contexts),
        ]),
      );
      const checkout = join(workspace, stepEnv.CHECKOUT_PATH ?? "");
      mkdirSync(checkout, { recursive: true });
      const run = spawnSync("bash", ["-e", "-c", step.run ?? ""], {
        cwd: dir,
        env: {
          ...env,
          ...stepEnv,
          ...extraEnv,
          GITHUB_WORKSPACE: workspace,
          GITHUB_SERVER_URL: `file://${dir}`,
          GITHUB_REPOSITORY: "infinitary-apps",
          RUNNER_ENVIRONMENT: "self-hosted",
        },
        encoding: "utf8",
      });
      expect(run.status, run.stderr).toBe(0);
      return checkout;
    };
    const alternates = (checkout: string) => join(checkout, ".git/objects/info/alternates");
    // Whether the checkout holds an object itself rather than through the history it borrows.
    const holdsItself = (checkout: string, object: string) => {
      const borrowed = existsSync(alternates(checkout));
      if (borrowed) renameSync(alternates(checkout), `${alternates(checkout)}.off`);
      try {
        return spawnSync("git", ["cat-file", "-e", object], { cwd: checkout, env }).status === 0;
      } finally {
        if (borrowed) renameSync(`${alternates(checkout)}.off`, alternates(checkout));
      }
    };
    const objectFiles = (gitDir: string) => {
      const files = new Map<string, number>();
      const walk = (folder: string) => {
        for (const entry of readdirSync(folder, { withFileTypes: true })) {
          const path = join(folder, entry.name);
          if (entry.isDirectory()) walk(path);
          else files.set(relative(gitDir, path), statSync(path).ino);
        }
      };
      walk(join(gitDir, "objects"));
      return files;
    };

    let checkout = job(source);
    expect(git(checkout, "rev-parse", "HEAD")).toBe(source);
    expect(readFileSync(alternates(checkout), "utf8")).toBe(`${kept}/objects\n`);
    expect(holdsItself(checkout, main)).toBe(false);
    expect(holdsItself(checkout, source)).toBe(true);
    const firstFetch = objectFiles(kept);

    // Between the jobs the root checkout's clean removes the checkout folder, main moves on,
    // a batch branch goes away and the change gets a new push.
    rmSync(join(workspace, "Application Support"), { recursive: true });
    const newMain = commit("app.txt", "Newer main app version");
    git(origin, "branch", "--quiet", "-D", "infinitary-batch/1311");
    git(origin, "switch", "--quiet", "inf/journey-checkout");
    const newSource = commit("change.txt", "A later push of the change");
    git(origin, "switch", "--quiet", "main");

    checkout = job(newSource);
    expect(git(checkout, "rev-parse", "HEAD")).toBe(newSource);
    expect(git(checkout, "rev-parse", "origin/main")).toBe(newMain);
    expect(git(checkout, "rev-parse", "origin/infinitary-batch/1310")).toBe(main);
    expect(git(checkout, "rev-parse", "v0.8.20^{commit}")).toBe(released);
    expect(git(checkout, "merge-base", "origin/main", "HEAD")).toBe(main);
    expect(git(checkout, "for-each-ref", "--format=%(refname)")).not.toMatch(
      /infinitary-batch\/1311|refs\/infinitary\/checkout/,
    );
    for (const [file, inode] of firstFetch)
      expect(statSync(join(kept, file)).ino, file).toBe(inode);
    expect(holdsItself(checkout, newMain)).toBe(false);
    expect(holdsItself(checkout, newSource)).toBe(true);
    for (const config of [join(checkout, ".git/config"), join(kept, "config")])
      expect(readFileSync(config, "utf8"), config).not.toMatch(/extraheader|local-fixture/);

    // A job cancelled during its fetch can leave a ref locked in the kept history.
    writeFileSync(join(kept, "refs/remotes/origin/main.lock"), "");
    const lockedMain = commit("app.txt", "Main app version after the lock");
    checkout = job(newSource);
    expect(git(checkout, "rev-parse", "HEAD")).toBe(newSource);
    expect(git(checkout, "rev-parse", "origin/main")).toBe(lockedMain);
    expect(existsSync(alternates(checkout))).toBe(false);
    expect(holdsItself(checkout, released)).toBe(true);
    expect(existsSync(kept)).toBe(false);

    checkout = job(newSource);
    expect(readFileSync(alternates(checkout), "utf8")).toBe(`${kept}/objects\n`);
    expect(git(checkout, "rev-parse", "origin/main")).toBe(lockedMain);
    expect(holdsItself(checkout, lockedMain)).toBe(false);

    // The source branch is not on the remote yet, so the first try's fetch fails beside the kept
    // copy. The step drops that copy and retries in a fresh checkout after a back-off, and the
    // stand-in back-off pushes the branch, so the retry fetches it. Ten seconds is not waited for.
    git(origin, "switch", "--quiet", "-c", "inf/late-source");
    const lateSource = commit("change.txt", "A push made between the tries");
    git(origin, "switch", "--quiet", "main");
    git(origin, "update-ref", "-d", "refs/heads/inf/late-source");
    const stubs = scratchDir("infinitary-journey-kept-sleep-");
    const sleepLog = join(stubs, "sleep.log");
    writeFileSync(
      join(stubs, "sleep"),
      [
        "#!/bin/bash",
        `printf 'sleep %s kept=%s\\n' "$1" "$(if [ -e "$KEPT_COPY" ]; then echo present; else echo gone; fi)" >> "$SLEEP_LOG"`,
        `git -C "$LATE_ORIGIN" update-ref refs/heads/inf/late-source "$LATE_SHA"`,
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    checkout = job("inf/late-source", {
      PATH: `${stubs}:${env.PATH}`,
      KEPT_COPY: kept,
      SLEEP_LOG: sleepLog,
      LATE_ORIGIN: origin,
      LATE_SHA: lateSource,
    });
    expect(readFileSync(sleepLog, "utf8")).toBe("sleep 10 kept=gone\n");
    expect(git(checkout, "rev-parse", "HEAD")).toBe(lateSource);
    expect(git(checkout, "rev-parse", "origin/main")).toBe(lockedMain);
    expect(existsSync(alternates(checkout))).toBe(false);
    expect(holdsItself(checkout, lockedMain)).toBe(true);
    expect(existsSync(kept)).toBe(false);
  }, 25_000);
  // DOTF-1351: the phone chooser's request job fetched main's whole history for about 4 minutes
  // in every job on the fork's Linux runner; it shares the copy the journeys checkout keeps.
  it("keeps the phone request's history in the same copy and leaves its own refs as a full fetch's", () => {
    const dir = scratchDir("infinitary-phone-kept-");
    const origin = join(dir, "infinitary-apps");
    git(dir, "init", "--quiet", "-b", "main", origin);
    const commit = (file: string, message: string) => {
      writeFileSync(join(origin, file), `${message}\n`);
      git(origin, "add", file);
      git(origin, "commit", "--quiet", "-m", message);
      return git(origin, "rev-parse", "HEAD");
    };
    commit("app.txt", "Released app version");
    git(origin, "tag", "v0.8.20");
    const main = commit("app.txt", "Main app version");
    git(origin, "branch", "infinitary-batch/1310");
    git(origin, "update-ref", "refs/infinitary/practice/1310", main);
    git(origin, "switch", "--quiet", "-c", "inf/phone-request");
    const source = commit("change.txt", "Requested phone version");
    git(origin, "switch", "--quiet", "main");

    const workflow = loadYamlFile(".github/workflows/phone.yml") as {
      jobs: Record<string, { steps: WorkflowStep[] }>;
    };
    const step = workflow.jobs.request?.steps.find(({ id }) => id === "checkout");
    if (!step?.run) throw new Error("the phone request job has no narrow checkout step");
    const runnerRepo = join(dir, "runner work", "infinitary-apps");
    const workspace = join(runnerRepo, "infinitary-apps");
    const kept = join(runnerRepo, "journey-history.git");
    const job = (sha: string, runnerEnvironment: string) => {
      const contexts = { github: { sha, token: "local-fixture" }, inputs: { base: "" } };
      const stepEnv = Object.fromEntries(
        Object.entries(step.env ?? {}).map(([key, value]) => [
          key,
          workflowString(value, contexts),
        ]),
      );
      mkdirSync(workspace, { recursive: true });
      const run = spawnSync("bash", ["-e", "-c", step.run ?? ""], {
        cwd: workspace,
        env: {
          ...env,
          ...stepEnv,
          GITHUB_WORKSPACE: workspace,
          GITHUB_SHA: sha,
          GITHUB_REF_NAME: "inf/phone-request",
          GITHUB_SERVER_URL: `file://${dir}`,
          GITHUB_REPOSITORY: "infinitary-apps",
          RUNNER_ENVIRONMENT: runnerEnvironment,
        },
        encoding: "utf8",
      });
      expect(run.status, run.stderr).toBe(0);
      return workspace;
    };
    const refs = (checkout: string) =>
      git(checkout, "for-each-ref", "--format=%(refname) %(objectname)");
    const alternates = join(workspace, ".git/objects/info/alternates");

    const full = refs(job(source, "github-hosted"));
    expect(existsSync(alternates)).toBe(false);
    expect(existsSync(kept)).toBe(false);

    let checkout = job(source, "self-hosted");
    expect(readFileSync(alternates, "utf8")).toBe(`${kept}/objects\n`);
    expect(refs(checkout)).toBe(full);
    expect(git(checkout, "rev-parse", "refs/infinitary/practice/1310")).toBe(main);
    expect(git(checkout, "rev-parse", "HEAD")).toBe(source);

    // A ref left locked in the kept copy fails its fetch: the job fetches in full and drops the copy.
    writeFileSync(join(kept, "refs/remotes/origin/main.lock"), "");
    const lockedMain = commit("app.txt", "Main app version after the lock");
    checkout = job(source, "self-hosted");
    expect(existsSync(alternates)).toBe(false);
    expect(existsSync(kept)).toBe(false);
    expect(git(checkout, "rev-parse", "origin/main")).toBe(lockedMain);
    expect(git(checkout, "rev-parse", "HEAD")).toBe(source);
  }, 25_000);
});
