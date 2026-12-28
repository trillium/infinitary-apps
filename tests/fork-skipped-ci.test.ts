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
const ADD_CLAUSE = `Put \`${CLAUSE}\` at the front of each listed job's if line (.capabilities/fork-skips-upstream-ci.md)`;

const android = loadYamlFile(".github/workflows/android.yml") as Workflow;
const ci = loadYamlFile(".github/workflows/ci.yml") as Workflow;

const STATUS = /\b(success|failure|always|cancelled)\s*\(/;
const expression = (condition: string) =>
  condition.trim().replace(/^\$\{\{\s*([\s\S]*?)\s*\}\}$/, "$1");

/**
 * Whether a job never starts on the fork, whatever its run: its condition
 * begins with the fork's clause, or it calls no status function and needs a
 * job that never starts there, since GitHub then skips it behind that job.
 * Any status function counts as one that may start it.
 */
function skipsOnFork(workflow: Workflow, name: string): boolean {
  const job = workflow.jobs[name];
  if (!job) throw new Error(`no job ${name}`);
  const condition = expression(job.if ?? "");
  if (condition.startsWith(CLAUSE)) return true;
  return (
    !STATUS.test(condition) && [job.needs ?? []].flat().some((need) => skipsOnFork(workflow, need))
  );
}

const unguarded = (workflow: Workflow, jobs: string[]) =>
  jobs.filter((name) => !skipsOnFork(workflow, name)).sort();

const ANDROID_OR_WINDOWS = /^\.\/\.github\/workflows\/(android|windows|wsl)[\w-]*\.ya?ml$/;
const androidOrWindowsJobs = (workflow: Workflow) =>
  Object.entries(workflow.jobs)
    .filter(
      ([, job]) =>
        ANDROID_OR_WINDOWS.test(job.uses ?? "") ||
        /windows/i.test(JSON.stringify(job["runs-on"] ?? "")),
    )
    .map(([name]) => name);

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
    github: {
      event_name: "pull_request",
      workflow: "Batch checks",
      ref: "refs/pull/9/merge",
      run_attempt: "1",
    },
    inputs: { trigger: "Merge batch", ref: "0".repeat(40), journeys: false, fill: false },
  },
  "a release's call": {
    github: {
      event_name: "workflow_dispatch",
      workflow: "release",
      ref: "refs/heads/main",
      run_attempt: "1",
    },
    inputs: { trigger: "Release", ref: "0".repeat(40), journeys: true, fill: false },
    needs: { request: { result: "success", outputs: { count: "12" } } },
  },
};

const at = (repository: string, contexts: Record<string, unknown> & { github: object }) => ({
  ...contexts,
  github: { ...contexts.github, repository },
});

describe("the fork starts no Android job", () => {
  it.each(Object.entries(androidRuns))(
    "android.yml starts nothing on the fork for %s",
    (_run, contexts) => {
      expect(started(android, at(FORK, contexts))).toEqual([]);
    },
  );

  it.each(Object.entries(androidRuns))(
    "android.yml still starts jobs in infinitary-labs for %s",
    (_run, contexts) => {
      expect(started(android, at(UPSTREAM, contexts))).not.toEqual([]);
    },
  );

  it("starts an affected request's checks, launch and journeys in infinitary-labs", () => {
    expect(started(android, at(UPSTREAM, androidRuns["an affected request"]))).toEqual(
      expect.arrayContaining([
        "checks",
        "journeys",
        "release-launch",
        "replace-older-request",
        "request",
      ]),
    );
  });

  it("guards every android.yml job, whatever its run", () => {
    expect(unguarded(android, Object.keys(android.jobs)), ADD_CLAUSE).toEqual([]);
  });
});

// Stand-ins for upstream's own Windows jobs: windows-tests as c6e78e76da added
// it to ci.yml, and batch-checks.yml's, which starts only on a path output.
const windowsJob = (condition: string): Workflow => ({
  jobs: {
    "journeys-list": {},
    "windows-tests": {
      needs: "journeys-list",
      if: `\${{ ${condition} }}`,
      uses: "./.github/workflows/windows.yml",
    },
  },
});
const upstreamWindowsConditions = [
  "!cancelled() && needs.journeys-list.result == 'success' && needs.journeys-list.outputs.windows-tests != ''",
  "needs.windows-paths.outputs.windows == 'true'",
];

describe("ci.yml starts no Android or Windows job on the fork", () => {
  it("guards every ci.yml job that calls the Android, Windows or WSL workflows or runs on Windows", () => {
    expect(unguarded(ci, androidOrWindowsJobs(ci)), ADD_CLAUSE).toEqual([]);
  });

  it.each(upstreamWindowsConditions)(
    "lists a Windows job until it carries the fork's clause: %s",
    (condition) => {
      const bare = windowsJob(condition);
      const guarded = windowsJob(CLAUSE + condition);
      expect(unguarded(bare, androidOrWindowsJobs(bare))).toEqual(["windows-tests"]);
      expect(unguarded(guarded, androidOrWindowsJobs(guarded))).toEqual([]);
    },
  );
});
