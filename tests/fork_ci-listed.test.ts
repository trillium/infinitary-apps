import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import {
  CI_WORKFLOW,
  ciRunFor,
  INTERVAL_MS,
  LIMIT_MS,
  type ListedRun,
  waitForCiRun,
} from "../scripts/fork_ci-listed.mjs";
import { githubScript, loadYamlFile, root, workflowValue } from "./helpers/releaseWorkflows";

// The fork's wait for its ci run (.capabilities/fork-ci-listed.md): a pull
// request's version holds until GitHub lists its ci run, since GitHub lists
// pull_request runs up to two minutes after the quick pull_request_target
// checks have passed, and the app merged #335 and #394 in that gap.

type Step = { uses?: string; with?: Record<string, unknown> };
type Job = {
  if?: string;
  name?: string;
  "runs-on"?: string;
  permissions?: Record<string, string>;
  steps?: Step[];
};
type Workflow = {
  on: Record<string, { types?: string[] } | null>;
  jobs: Record<string, Job>;
};

const FORK = "trillium/infinitary-apps";
const repo = { owner: "trillium", repo: "infinitary-apps" };
const head = "c939a67a090964d58a80cc852e6c7bcb950af6b8";
const branch = "inf/send-a-message-when-dictation-ends-with-a-line-dc41";
const pull = { number: 394, head: { sha: head, ref: branch, repo: { full_name: FORK } } };

const ciRun = (fields: Partial<ListedRun> = {}): ListedRun => ({
  id: 51577830218,
  status: "queued",
  event: "pull_request",
  head_sha: head,
  head_branch: branch,
  head_repository: { full_name: FORK },
  ...fields,
});

/** A GitHub whose ci run lists answer in turn, each an answer or a thrown error. */
function standIn(answers: (ListedRun[] | Error)[]) {
  const asked: Record<string, unknown>[] = [];
  const github = {
    rest: {
      actions: {
        listWorkflowRuns: async (params: Record<string, unknown>) => {
          asked.push(params);
          const answer = answers.length > 1 ? answers.shift() : answers[0];
          if (answer instanceof Error) throw answer;
          return { data: { total_count: answer?.length ?? 0, workflow_runs: answer ?? [] } };
        },
      },
    },
  };
  return { github, asked };
}

function actionsCore() {
  const lines: { info: string[]; warning: string[]; failed: string[] } = {
    info: [],
    warning: [],
    failed: [],
  };
  return {
    lines,
    core: {
      info: (line: string) => lines.info.push(line),
      warning: (line: string) => lines.warning.push(line),
      setFailed: (line: string) => lines.failed.push(line),
    },
  };
}

/** A clock that moves only when the wait sleeps. */
function clock() {
  let at = 1_798_105_000_000;
  const slept: number[] = [];
  return {
    slept,
    now: () => at,
    sleep: async (ms: number) => {
      slept.push(ms);
      at += ms;
    },
  };
}

async function wait(answers: (ListedRun[] | Error)[], fields: Record<string, unknown> = {}) {
  const { github, asked } = standIn(answers);
  const { core, lines } = actionsCore();
  const time = clock();
  const result = await waitForCiRun({
    github,
    context: { repo, payload: { pull_request: pull } },
    core,
    now: time.now,
    sleep: time.sleep,
    ...fields,
  });
  return { result, asked, lines, slept: time.slept };
}

describe("the wait for a version's ci run", () => {
  it("passes on its first read when GitHub already lists the run", async () => {
    const { result, asked, lines, slept } = await wait([[ciRun()]]);
    expect(result).toBe("listed");
    expect(slept).toEqual([]);
    expect(lines.failed).toEqual([]);
    expect(asked).toEqual([
      {
        ...repo,
        workflow_id: CI_WORKFLOW,
        event: "pull_request",
        head_sha: head,
        per_page: 100,
      },
    ]);
  });

  it("keeps running while GitHub lists no run, and passes once it lists one", async () => {
    // #394: the quick checks passed by 1:38:00 AM and GitHub listed ci at 1:38:43.
    const { result, asked, lines, slept } = await wait([[], [], [], [], [ciRun()]]);
    expect(result).toBe("listed");
    expect(asked).toHaveLength(5);
    expect(slept).toEqual([INTERVAL_MS, INTERVAL_MS, INTERVAL_MS, INTERVAL_MS]);
    expect(lines.info.join("\n")).toContain("found on read 5");
    expect(lines.failed).toEqual([]);
  });

  it("counts only a pull_request run at the event's commit, branch and repository", async () => {
    const others = [
      ciRun({ event: "push" }),
      ciRun({ head_sha: "56fc077a0c5e8885f57765e8dd134c1612b44374" }),
      ciRun({ head_branch: "inf/another-change" }),
      ciRun({ head_repository: { full_name: "someone/infinitary-apps" } }),
    ];
    for (const other of others) expect(ciRunFor([other], pull)).toBeUndefined();
    expect(ciRunFor([...others, ciRun({ id: 7 })], pull)?.id).toBe(7);
    expect(
      ciRunFor([ciRun({ head_repository: { full_name: "Trillium/Infinitary-Apps" } })], pull),
    ).toBeDefined();
  });

  it("fails at its limit when GitHub never lists the run, naming what passes it", async () => {
    const { result, asked, lines, slept } = await wait([[ciRun({ event: "push" })]]);
    expect(result).toBe("not listed");
    expect(slept.reduce((sum, ms) => sum + ms, 0)).toBe(LIMIT_MS);
    expect(asked).toHaveLength(LIMIT_MS / INTERVAL_MS + 1);
    expect(lines.failed).toHaveLength(1);
    expect(lines.failed[0]).toContain(
      `no ci.yml pull_request run at ${head} on ${branch} within 15 minutes`,
    );
    expect(lines.failed[0]).toContain(
      "Once a ci run is listed at this version, run this job again.",
    );
  });

  it("reads again after a read GitHub refuses, and names the refusal when it ends", async () => {
    const dropped = new Error("Server Error");
    const listed = await wait([dropped, dropped, [ciRun()]]);
    expect(listed.result).toBe("listed");
    expect(listed.lines.warning).toHaveLength(2);
    expect(listed.lines.warning[0]).toContain("Read 1 of ci.yml's runs");

    const refused = await wait([dropped], { limitMs: 3 * INTERVAL_MS });
    expect(refused.result).toBe("not listed");
    expect(refused.asked).toHaveLength(4);
    expect(refused.lines.failed[0]).toContain("The last read failed: Server Error.");
  });

  it("fails an event that names no pull request", async () => {
    const { github, asked } = standIn([[ciRun()]]);
    const { core, lines } = actionsCore();
    expect(await waitForCiRun({ github, context: { repo, payload: {} }, core })).toBe(
      "no pull request",
    );
    expect(asked).toEqual([]);
    expect(lines.failed).toHaveLength(1);
  });
});

describe("fork_ci-listed.yml", () => {
  const workflow = loadYamlFile(".github/workflows/fork_ci-listed.yml") as Workflow;
  const ci = loadYamlFile(`.github/workflows/${CI_WORKFLOW}`) as Workflow;
  const job: Job = workflow.jobs.wait ?? {};

  it("starts on every pull request event ci.yml's pull_request trigger starts on", () => {
    expect(Object.keys(workflow.on)).toEqual(["pull_request_target"]);
    expect(Object.keys(ci.on)).toContain("pull_request");
    // GitHub's events when a pull_request trigger names no types.
    const ciEvents = ci.on.pull_request?.types ?? ["opened", "synchronize", "reopened"];
    expect(workflow.on.pull_request_target?.types).toEqual(expect.arrayContaining(ciEvents));
  });

  it("runs only in the fork, under a literal name that leads with its trigger", () => {
    const starts = (repository: string) =>
      workflowValue(job.if ?? "", { github: { repository, event_name: "pull_request_target" } });
    expect(starts(FORK)).toBe(true);
    expect(starts("infinitary-labs/infinitary-apps")).toBe(false);
    expect(job.name).toBe("Pull request · Wait for the ci run");
  });

  it("reads only run lists and checks out only its script from the default branch", () => {
    expect(job.permissions).toEqual({ actions: "read", contents: "read" });
    const checkout = job.steps?.find((step) => step.uses?.startsWith("actions/checkout@"));
    expect(checkout?.with).toEqual({
      "persist-credentials": false,
      "sparse-checkout": "scripts/fork_ci-listed.mjs",
      "sparse-checkout-cone-mode": false,
    });
  });

  it("runs the checked-out wait and passes once GitHub lists the run", async () => {
    const script = job.steps?.find((step) => step.uses?.startsWith("actions/github-script@"))?.with
      ?.script as string;
    const { github, asked } = standIn([[ciRun()]]);
    const { core, lines } = actionsCore();
    await githubScript(script, ["github", "context", "core", "process", "require"])(
      github,
      { repo, payload: { pull_request: pull } },
      core,
      { env: { GITHUB_WORKSPACE: root } },
      createRequire(import.meta.url),
    );
    expect(asked).toHaveLength(1);
    expect(lines.failed).toEqual([]);
    expect(lines.info.at(-1)).toBe("listed");
  });
});
