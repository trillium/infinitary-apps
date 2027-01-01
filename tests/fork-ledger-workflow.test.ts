import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { env, ledgerRepo } from "../.capabilities/test/fixture.mjs";
import { runJobNames, runJobs } from "./helpers/ciJobNames";
import { jobStarts, loadYamlFile, workflowString } from "./helpers/releaseWorkflows";

// The captain: "Build a script for them", the fork's naming commits. The task's goal: "a fork-only
// workflow on push to main" names each landed commit, "with a pull request check that a feature
// change edits its entry". The scripts' own tests are in .capabilities/test.
// The ledger check's goal: a push to main that leaves .capabilities/verify.sh failing fails this
// workflow's run, so a commit named by hand that needs no name, or a status line verify.sh cannot
// read, shows on the push that brought it.

const FILE = "fork-ledger.yml";
const FORK = "trillium/infinitary-apps";
const NAMING = "Main push · Name landed commits in the fork's ledger";
const CHECK = "Main push · Check the fork's ledger with verify.sh";
const NONE_YET = "none yet (named once it lands on the fork's main)";
const started = (repository: string, event_name: string) =>
  runJobNames(FILE, { github: { event_name, repository } });

describe("the fork's ledger workflow", () => {
  it("names and then checks on a push, and checks the entry on a pull request, in the fork alone", () => {
    expect(started(FORK, "push")).toEqual([NAMING, CHECK]);
    expect(started(FORK, "pull_request")).toEqual(["Pull request · Fork ledger entry"]);
    for (const event of ["push", "pull_request"])
      expect(started("infinitary-labs/infinitary-apps", event)).toEqual([]);
  });

  // Intent: the fork's ledger pull-request check failed correct pull requests into the temporary
  // rebuild branch (tmp/rebuild-0823-final), whose branch keeps its commits and whose commits the
  // naming on main names one by one. The entry check therefore runs only for pull requests into
  // main, the branch whose pull requests land as one squashed change.
  it("starts on main's pushes and pull requests into main alone, and lets no pull request's code hold a token that writes", () => {
    const workflow = loadYamlFile(`.github/workflows/${FILE}`) as unknown as {
      on: Record<string, { branches?: string[] } | null>;
      permissions: Record<string, string>;
    };
    expect(Object.keys(workflow.on).toSorted()).toEqual(["pull_request", "push"]);
    expect(workflow.on.push?.branches).toEqual(["main"]);
    expect(workflow.on.pull_request?.branches).toEqual(["main"]);

    const granted = (event_name: string) =>
      runJobs(FILE, { github: { event_name, repository: FORK } }).map(
        ({ job }) => (job as { permissions?: unknown }).permissions ?? workflow.permissions,
      );
    expect(granted("push")).toEqual([
      { contents: "write", statuses: "write" },
      { contents: "read" },
    ]);
    expect(granted("pull_request")).toEqual([{ contents: "read" }]);
  });
});

type Step = {
  id?: string;
  if?: string;
  name?: string;
  uses?: string;
  with?: Record<string, unknown>;
  run?: string;
  env?: Record<string, string>;
};
type WorkflowJob = {
  if?: string;
  needs?: string | string[];
  outputs?: Record<string, string>;
  steps: Step[];
};
/** One job of a main push's run: whether it passed, what it printed, its outputs and the commit it checked out. */
type Ran = { passed: boolean; output: string; outputs: Record<string, string>; checkedOut: string };

const folders: string[] = [];
const scratch = (prefix: string) => {
  const folder = mkdtempSync(join(tmpdir(), prefix));
  folders.push(folder);
  return folder;
};
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});
const at = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", env }).trim();

/** The fork's main as a bare repository, and a working copy that lands changes on it. */
function forkMain() {
  const ledger = ledgerRepo();
  folders.push(ledger.repo);
  const remote = scratch("ledger-main-");
  at(remote, "init", "-q", "--bare", "-b", "main");
  // The reflog is the record of main's updates that GitHub keeps, naming pushes included.
  at(remote, "config", "core.logAllRefUpdates", "always");
  ledger.git("remote", "add", "origin", remote);
  return {
    ...ledger,
    remote,
    onMain: (...args: string[]) => at(remote, ...args),
    toMain: () => ledger.git("push", "-q", "origin", "HEAD:main"),
    // The naming pushes to main, so a later landing starts from what it pushed.
    fromMain: () => {
      ledger.git("fetch", "-q", "origin", "main");
      ledger.git("merge", "-q", "--ff-only", "FETCH_HEAD");
    },
  };
}

/** Main's updates, newest first, one `before after` line each, as the naming job reads GitHub's record. */
const updates = (remote: string) =>
  readFileSync(join(remote, "logs/refs/heads/main"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split(" ", 2).join(" "))
    .reverse();

/**
 * A `gh` first on the search path that answers the naming job's read of main's updates from the bare
 * main's record, so no case reaches GitHub.
 */
function standInGh(remote: string) {
  const bin = scratch("ledger-gh-");
  writeFileSync(join(bin, "updates"), `${updates(remote).join("\n")}\n`);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\ncat "${join(bin, "updates")}"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  return bin;
}

/** Runs one job's steps as a runner would, in a clone of main, for the push from `before` to `after`. */
function runJob(
  id: string,
  job: WorkflowJob,
  remote: string,
  event: { before: string; after: string },
  needs: Record<string, unknown>,
): Ran {
  const github = {
    event_name: "push",
    repository: FORK,
    ref: "refs/heads/main",
    ref_name: "main",
    sha: event.after,
    token: "stand-in-token",
    event,
  };
  const contexts = { github, needs };
  const runner = {
    GITHUB_ACTIONS: "",
    GITHUB_REPOSITORY: FORK,
    GITHUB_REF: github.ref,
    GITHUB_REF_NAME: github.ref_name,
    RUNNER_TEMP: scratch(`ledger-${id}-temp-`),
    PATH: `${standInGh(remote)}:${env.PATH}`,
  };
  const steps: Record<string, { outputs: Record<string, string> }> = {};
  let cwd = "";
  let checkedOut = "";
  let output = "";
  for (const step of job.steps) {
    // The checkout here never fails, so the wait for GitHub and the second checkout never run.
    if (step.if?.includes("steps.checkout.outcome == 'failure'")) continue;
    if (step.uses?.startsWith("actions/checkout@")) {
      // Stands in for actions/checkout with a whole clone at the step's ref, or at the pushed commit
      // when it names none, as on a push; its sparse, blobless and shallow settings are left to a
      // real run on GitHub.
      cwd = scratch(`ledger-${id}-`);
      at(cwd, "clone", "-q", remote, ".");
      // verify.sh matches nine-character names, which a repository this small would shorten to seven.
      at(cwd, "config", "core.abbrev", "9");
      at(
        cwd,
        "checkout",
        "-q",
        "--detach",
        workflowString(String(step.with?.ref ?? ""), contexts) || event.after,
      );
      checkedOut = at(cwd, "rev-parse", "HEAD");
      continue;
    }
    // The scratch project has no upstream, so the ledger's scripts start their range at verify.sh's BASE;
    // setup-node's Node is the test's own.
    if (!step.run || step.name === "Fetch upstream's main") continue;
    const outputFile = join(scratch(`ledger-${id}-output-`), "output");
    const stepEnv = Object.fromEntries(
      Object.entries(step.env ?? {}).map(([key, value]) => [key, workflowString(value, contexts)]),
    );
    const script = workflowString(step.run, contexts);
    const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
      cwd,
      encoding: "utf8",
      env: { ...env, ...runner, ...stepEnv, GITHUB_OUTPUT: outputFile },
    });
    output += `${result.stdout}${result.stderr}`;
    if (result.status !== 0) return { passed: false, output, outputs: {}, checkedOut };
    if (step.id) {
      const written = existsSync(outputFile) ? readFileSync(outputFile, "utf8") : "";
      steps[step.id] = {
        outputs: Object.fromEntries(
          written
            .split("\n")
            .filter(Boolean)
            .map((line) => line.split(/=(.*)/s, 2)),
        ),
      };
    }
  }
  const outputs = Object.fromEntries(
    Object.entries(job.outputs ?? {}).map(([key, value]) => [
      key,
      workflowString(value, { steps }),
    ]),
  );
  return { passed: true, output, outputs, checkedOut };
}

/**
 * Runs each job a push to main starts, in the workflow's order, each once the jobs it needs have
 * passed, as GitHub reads a condition that calls no status function; `ended` runs once a job ends.
 */
function mainPush(remote: string, ended: Record<string, () => void> = {}): Record<string, Ran> {
  const { jobs } = loadYamlFile(`.github/workflows/${FILE}`) as unknown as {
    jobs: Record<string, WorkflowJob>;
  };
  const [newest = ""] = updates(remote);
  const [before = "", after = ""] = newest.split(" ");
  const ran: Record<string, Ran> = {};
  for (const [id, job] of Object.entries(jobs)) {
    const needed = [job.needs ?? []].flat();
    const passed = needed.every((need) => ran[need]?.passed);
    const needs = Object.fromEntries(
      needed.map((need) => [
        need,
        { result: ran[need]?.passed ? "success" : "failure", outputs: ran[need]?.outputs ?? {} },
      ]),
    );
    const contexts = { github: { event_name: "push", repository: FORK, sha: after }, needs };
    if (
      !jobStarts(job.if ?? "true", contexts, {
        success: passed,
        failure: !passed,
        always: true,
        cancelled: false,
      })
    )
      continue;
    ran[id] = runJob(id, job, remote, { before, after }, needs);
    ended[id]?.();
  }
  return ran;
}

describe("a push to main checks the ledger with verify.sh after the naming", {
  timeout: 30_000,
}, () => {
  /** A fork whose main holds one landed change that the naming then named. */
  function namedFork() {
    const fork = forkMain();
    fork.land("feat(a): add a (#7)", { "src/a.ts": "a\n" }, { a: NONE_YET });
    fork.toMain();
    const ran = mainPush(fork.remote);
    fork.fromMain();
    return { ...fork, ran };
  }

  it("passes once the naming has named the landed change, at the commit the naming pushed", () => {
    const { ran, onMain } = namedFork();

    expect(ran["name-landed"]?.passed).toBe(true);
    expect(ran.verify).toMatchObject({ passed: true, checkedOut: onMain("rev-parse", "main") });
    expect(onMain("log", "-1", "--format=%s", "main")).toMatch(/^docs\(fork\): name the landed /);
    expect(ran.verify?.output).toContain("fork commits: 1, named: 1");
  });

  it("fails the run when an entry names by hand a commit that edits only the ledger", () => {
    const { land, put, read, toMain, remote } = namedFork();
    const ledgerOnly = land("docs(fork): say more about a", {
      ".capabilities/a.md": `${read(".capabilities/a.md")}More.\n`,
    });
    put(
      ".capabilities/a.md",
      read(".capabilities/a.md").replace(/^(- Commits: .*)$/m, `$1 \`${ledgerOnly}\``),
    );
    land("docs(fork): name a's ledger edit by hand", {});
    toMain();

    const ran = mainPush(remote);

    expect(ran["name-landed"]).toMatchObject({ passed: true });
    expect(ran["name-landed"]?.output).toContain("No naming commit to push.");
    expect(ran.verify?.passed).toBe(false);
    expect(ran.verify?.output).toContain(
      `commit ${ledgerOnly} is not a fork-only commit reachable from HEAD`,
    );
  });

  it("fails the run when an entry's status line is one verify.sh cannot read", () => {
    const { land, read, toMain, remote } = namedFork();
    land("docs(fork): shorten a's status", {
      ".capabilities/a.md": read(".capabilities/a.md").replace(
        "- Status: kept (compared)",
        "- Status: kept",
      ),
    });
    toMain();

    const ran = mainPush(remote);

    expect(ran["name-landed"]?.passed).toBe(true);
    expect(ran.verify?.passed).toBe(false);
    expect(ran.verify?.output).toContain(".capabilities/a.md has no status");
  });

  it("checks the commit the naming left main at when main moves on before the check starts", () => {
    const { land, toMain, fromMain, onMain, remote } = forkMain();
    land("feat(a): add a", { "src/a.ts": "a\n" }, { a: NONE_YET });
    toMain();
    let later = "";

    // A change that edits no entry lands between the two jobs; only the next run tries to name it.
    const ran = mainPush(remote, {
      "name-landed": () => {
        fromMain();
        later = land("feat(b): add b", { "src/b.ts": "b\n" });
        toMain();
      },
    });

    expect(onMain("rev-parse", "main").slice(0, 9)).toBe(later);
    expect(ran.verify).toMatchObject({ passed: true, checkedOut: onMain("rev-parse", "main^") });
  });
});
