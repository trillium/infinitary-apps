import { describe, expect, it } from "vitest";
import { jobStarts, loadYamlFile } from "./helpers/releaseWorkflows.ts";

// The fork runs none of upstream's Android or Windows CI
// (.capabilities/fork-skips-upstream-ci.md): one clause at the front of each
// such job's `if:` line skips it on the fork and leaves it as upstream wrote it
// everywhere else. These lines stay out of every upstream contribution.

type Job = { if?: string; needs?: string | string[]; uses?: string; "runs-on"?: unknown };
type Workflow = { jobs: Record<string, Job> };

const FORK = "trillium/infinitary-apps";
const UPSTREAM = "infinitary-labs/infinitary-apps";
const CLAUSE = `github.repository != '${FORK}' && `;

const android = loadYamlFile(".github/workflows/android.yml") as Workflow;
const ci = loadYamlFile(".github/workflows/ci.yml") as Workflow;

const withoutClause = (workflow: Workflow): Workflow => ({
  jobs: Object.fromEntries(
    Object.entries(workflow.jobs).map(([name, job]) => [
      name,
      job.if === undefined ? job : { ...job, if: job.if.replace(CLAUSE, "") },
    ]),
  ),
});

/**
 * The jobs a run starts, as GitHub reads their conditions: a condition with no
 * status function starts only when every job it needs started and passed, so a
 * job behind a skipped one skips too, as android.yml's `journeys` does behind
 * `request`.
 */
function started(workflow: Workflow, contexts: Record<string, unknown>): string[] {
  const starts = new Map<string, boolean>();
  const visit = (name: string): boolean => {
    const known = starts.get(name);
    if (known !== undefined) return known;
    const job = workflow.jobs[name];
    if (!job) throw new Error(`no job ${name}`);
    const success = [job.needs ?? []].flat().every(visit);
    const result = jobStarts(job.if ?? "true", contexts, {
      success,
      failure: false,
      always: true,
      cancelled: false,
    });
    starts.set(name, result);
    return result;
  };
  return Object.keys(workflow.jobs).filter(visit).sort();
}

const request = (inputs: Record<string, unknown>) => ({
  github: {
    event_name: "workflow_dispatch",
    workflow: "android",
    ref: "refs/heads/inf/a-phone-change-1234",
    run_attempt: "1",
  },
  inputs: { affected: true, parts: "", journeys: true, base: "origin/main", ...inputs },
  needs: { request: { result: "success", outputs: { count: "3" } } },
});
const androidRuns = {
  "an affected request": request({}),
  "a whole request": request({ affected: false }),
  "a play listing request": request({ parts: "play-listing" }),
  "a build-only request": request({ journeys: false }),
  "a batch's call": {
    github: { event_name: "pull_request", workflow: "Batch checks", ref: "refs/pull/9/merge", run_attempt: "1" },
    inputs: { trigger: "Merge batch", ref: "0".repeat(40), journeys: false, fill: false },
  },
  "a release's call": {
    github: { event_name: "workflow_dispatch", workflow: "release", ref: "refs/heads/main", run_attempt: "1" },
    inputs: { trigger: "Release", ref: "0".repeat(40), journeys: true, fill: false },
    needs: { request: { result: "success", outputs: { count: "12" } } },
  },
};

const at = (repository: string, contexts: Record<string, unknown> & { github: object }) => ({
  ...contexts,
  github: { ...contexts.github, repository },
});

describe("the fork starts no Android job", () => {
  it.each(Object.entries(androidRuns))("android.yml starts nothing on the fork for %s", (_run, contexts) => {
    expect(started(android, at(FORK, contexts))).toEqual([]);
  });

  it.each(Object.entries(androidRuns))(
    "android.yml starts the jobs upstream wrote in infinitary-labs for %s",
    (_run, contexts) => {
      const upstream = started(android, at(UPSTREAM, contexts));
      expect(upstream).toEqual(started(withoutClause(android), at(UPSTREAM, contexts)));
      expect(upstream).not.toEqual([]);
    },
  );

  it("starts the request's checks, launch and journeys upstream", () => {
    expect(started(android, at(UPSTREAM, androidRuns["an affected request"]))).toEqual([
      "checks",
      "journeys",
      "release-launch",
      "replace-older-request",
      "request",
    ]);
  });
});

const ANDROID_OR_WINDOWS = /^\.\/\.github\/workflows\/(android|windows|wsl)[\w-]*\.ya?ml$/;
const callsAndroidOrWindows = (job: Job) =>
  ANDROID_OR_WINDOWS.test(job.uses ?? "") || /windows/i.test(JSON.stringify(job["runs-on"] ?? ""));

/**
 * The context that lets a job's own condition pass: every job it reads passed
 * with a nonempty output, and every input on.
 */
function letThrough(condition: string, event: string, repository: string) {
  const needs: Record<string, { result: string; outputs: Record<string, string> }> = {};
  for (const [, job, output] of condition.matchAll(/needs\.([\w-]+)\.(?:outputs\.([\w-]+)|result)/g)) {
    if (!job) continue;
    const read = (needs[job] ??= { result: "success", outputs: {} });
    if (output) read.outputs[output] = "tests/windows-only.test.ts";
  }
  return {
    github: { event_name: event, repository, ref: "refs/heads/inf/a-change-1234", workflow: "ci" },
    inputs: { sweep: true, branch_check: true },
    needs,
  };
}

/** The Android and Windows jobs of a workflow that would start on the fork. */
function forkStarting(workflow: Workflow): string[] {
  return Object.entries(workflow.jobs)
    .filter(([, job]) => callsAndroidOrWindows(job))
    .filter(([, job]) =>
      ["push", "pull_request", "workflow_dispatch"].some((event) => {
        const condition = job.if ?? "true";
        return jobStarts(condition, letThrough(condition, event, FORK), {
          success: true,
          failure: false,
          always: true,
          cancelled: false,
        });
      }),
    )
    .map(([name]) => name)
    .sort();
}

// A stand-in for upstream's windows-tests job as c6e78e76da added it to
// ci.yml.
const windowsTests = (condition: string): Workflow => ({
  jobs: {
    "windows-tests": {
      needs: "journeys-list",
      if: `\${{ ${condition}!cancelled() && needs.journeys-list.result == 'success' && needs.journeys-list.outputs.windows-tests != '' }}`,
      uses: "./.github/workflows/windows.yml",
    },
  },
});

describe("ci.yml starts no Android or Windows job on the fork", () => {
  it("has none that would start on the fork", () => {
    expect(
      forkStarting(ci),
      `Put \`${CLAUSE}\` at the front of each listed job's if line in ci.yml (.capabilities/fork-skips-upstream-ci.md)`,
    ).toEqual([]);
  });

  it("finds upstream's windows-tests job until it carries the fork's clause", () => {
    expect(forkStarting(windowsTests(""))).toEqual(["windows-tests"]);
    expect(forkStarting(windowsTests(CLAUSE))).toEqual([]);
  });

  it("leaves the guarded windows-tests job to start in infinitary-labs", () => {
    const job = windowsTests(CLAUSE).jobs["windows-tests"];
    const condition = job?.if ?? "";
    const contexts = letThrough(condition, "push", UPSTREAM);
    expect(jobStarts(condition, contexts, { success: true, failure: false, always: true, cancelled: false })).toBe(
      true,
    );
  });
});
