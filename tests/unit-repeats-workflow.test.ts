import { describe, expect, it } from "vitest";
import { TEST_GROUPS } from "../scripts/check-lanes.mjs";
import { loadYamlFile, workflowString, workflowValue } from "./helpers/releaseWorkflows.ts";

type Job = { if?: string; strategy?: { matrix?: { shard?: number[] } } };
const jobs = loadYamlFile(".github/workflows/ci.yml").jobs as Record<string, Job>;
// A request runs the sweeps only when it sets ci.yml's `sweep` input. The
// code checks count one part of the tests a change reaches, so the job for
// parts past the ones that start at once starts nothing
// (release-workflows-pr-checks.test.ts holds a wider change's, INF-5493).
const needs = {
  "code-checks": { outputs: { "reach-parts": "[]" } },
  "journeys-list": { outputs: { "reader-parts": "[]", browser: "true" } },
};
const selected = (
  event: string,
  sweep = event !== "pull_request",
  rounds = "",
  vars: Record<string, string> = {},
  given: Record<string, unknown> = needs,
) =>
  Object.entries(jobs)
    // cancel-run watches the run and holds no test cohort; release-workflows-journey-hold.test.ts owns it.
    .filter(([name]) => name !== "cancel-run")
    .filter(
      ([, job]) =>
        job.if === undefined ||
        workflowValue(job.if, {
          github: { event_name: event },
          inputs: { sweep, edited_rounds: rounds },
          needs: given,
          vars,
        }) === true,
    )
    .map(([name]) => name)
    .sort();

// INF-17739, the captain's pick "Repeat on GitHub, start now": edited tests
// repeat inside the jobs that run the tests a change reaches, so a change
// starts no job for them. Round counts and that selection belong to
// unit-repeats.test.ts.
describe("the branch check repeats edited tests in the jobs it already starts", () => {
  it("selects only the retained baseline jobs for a pull request", () => {
    // INF-2234's independently approved main change also keeps probe sweeps off PRs.
    // INF-2915's plan leaves one pull request job: the startup fixtures leave
    // the pull request and the critical path runs inside the build check;
    // it runs no unit cohort.
    // INF-5577's review split that job into three side by side, and
    // INF-7808's velocity review moved every browser test into a fourth.
    // INF-8593's velocity review starts the later parts beside them; each
    // ends at once when the change needs fewer.
    expect(selected("pull_request")).toEqual([
      "browser-tests",
      "build",
      "code-checks",
      "reached-tests",
      "reached-tests-parts",
    ]);
  });

  it("selects only the code and build jobs for a request that does not ask for the sweep", () => {
    expect(selected("workflow_dispatch", false)).toEqual(["build", "code-checks"]);
  });

  // The fork's own variable CI_PULL_REQUEST_ONLY leaves a task branch's check
  // to its pull request; a push keeps only the journeys list, which no pull
  // request run has and whose status the merge reading needs.
  it("starts only the journeys list on a push when CI_PULL_REQUEST_ONLY is true, and the pull request's jobs as before", () => {
    const only = { CI_PULL_REQUEST_ONLY: "true" };
    expect(selected("push", false, "", only)).toEqual(["journeys-list"]);
    // The later parts of the tests a change reaches start by themselves when the list or its count could not be read.
    const unread = { "code-checks": { outputs: {} }, "journeys-list": { outputs: {} } };
    expect(selected("push", false, "", only, unread)).toEqual(["journeys-list"]);
    expect(selected("pull_request", false, "", only)).toEqual(selected("pull_request", false));
    expect(selected("push", false)).toContain("code-checks");
  });

  it.each([
    [
      "push",
      [
        "browser-tests",
        "docs-site",
        "journeys-list",
        "linux-secrets",
        "reached-tests",
        "reached-tests-parts",
        "share-page",
        "worker-environments",
      ],
    ],
    ["workflow_dispatch", []],
  ])("preserves full ordinary cohorts on %s, without repeat jobs", (event, reached) => {
    expect(selected(event)).toEqual(
      ["build", "code-checks", "integration-tests", "probe-tests", ...reached, "unit-tests"].sort(),
    );
    // A request's integration groups are the swept batch's (INF-11196): two
    // left one past its time limit on GitHub's hosted Ubuntu.
    expect(jobs["integration-tests"]?.strategy?.matrix?.shard).toEqual(
      TEST_GROUPS.filter(({ tests }) => tests === "Integration tests").map(({ shard }) => shard),
    );
  });
});

// INF-17739's ask: a change pushed before the branch check repeated edited
// tests gets its rounds in the way that costs it least, with no new push.
describe("a request for one pushed version's edited tests", () => {
  const version = "94714494175".padEnd(40, "0");
  type Named = { if?: string; needs?: string[]; steps?: { env?: Record<string, string> }[] };
  const mark = (jobs as Record<string, Named>)["edited-rounds-mark"];
  const requested = {
    github: { event_name: "workflow_dispatch" },
    inputs: { edited_rounds: version },
  };

  it("starts none of the other jobs", () => {
    // `needs` above counts no part, so the matrix job is judged below.
    expect(selected("workflow_dispatch", false, version)).toEqual([
      "edited-rounds-list",
      "edited-rounds-mark",
    ]);
  });

  it("cancels only an earlier request for the same version", () => {
    const { group } = loadYamlFile(".github/workflows/ci.yml").concurrency as { group: string };
    const named = (rounds: string) =>
      workflowString(group, {
        github: { ref: "refs/heads/main" },
        inputs: { edited_rounds: rounds },
      });
    expect(named("")).toBe("ci-refs/heads/main");
    expect(named(version)).not.toBe(named("1".repeat(40)));
    expect(named(version)).not.toBe(named(""));
  });

  it.each([
    ["every part passed", "success", "success", "[{}]", true],
    ["the version edits no test file", "success", "skipped", "", true],
    ["a part failed", "success", "failure", "[{}]", false],
    ["a part was cancelled", "success", "cancelled", "[{}]", false],
    ["the parts never started", "success", "skipped", "[{}]", false],
    ["the count failed", "failure", "skipped", "", false],
  ])("marks the version when %s", (_case, list, rounds, parts, passed) => {
    const needs = {
      "edited-rounds-list": { result: list, outputs: { parts } },
      "edited-rounds": { result: rounds },
    };
    expect(workflowValue(mark?.if ?? "", { ...requested, needs })).toBe(true);
    expect(workflowValue(mark?.steps?.[0]?.env?.PASSED ?? "", { ...requested, needs })).toBe(
      passed,
    );
  });
});

// INF-16142's fix 3: bf9c0f3b05 broke readPolicy.registry.integration.test.ts,
// which only windows.yml's tests job runs, and its branch check passed with the
// file's Windows cases skipped on Linux. A pushed branch's check now runs the
// Windows-only tests its change reaches through that job alone.
describe("the branch check's Windows-only tests", () => {
  type Step = {
    id?: string;
    name?: string;
    if?: string;
    run?: string;
    env?: Record<string, string>;
  };
  type CallJob = Job & {
    needs?: string;
    uses?: string;
    with?: Record<string, string>;
    steps?: Step[];
  };
  const ci = jobs as Record<string, CallJob>;
  const windows = loadYamlFile(".github/workflows/windows.yml").jobs as Record<string, CallJob>;
  const listed = (result: string, tests: string) => ({
    github: { event_name: "push" },
    needs: { "journeys-list": { result, outputs: { "windows-tests": tests } } },
  });
  const registry = "src/core/policy/readPolicy.registry.integration.test.ts";

  it("lists them in the journeys list job and calls windows.yml with that list", () => {
    const step = ci["journeys-list"]?.steps?.find((found) => found.id === "windows-tests");
    expect(step?.run).toBe(
      'node scripts/unit-repeats.ts --reach --base "$CHANGE_BASE" --windows --branch-parts',
    );
    const call = ci["windows-tests"];
    expect(call?.needs).toBe("journeys-list");
    expect(call?.uses).toBe("./.github/workflows/windows.yml");
    expect(workflowValue(call?.with?.tests ?? "", listed("success", registry))).toBe(registry);
    expect(workflowValue(call?.if ?? "", listed("success", registry))).toBe(true);
    expect(workflowValue(call?.if ?? "", listed("success", ""))).toBe(false);
    expect(workflowValue(call?.if ?? "", listed("failure", registry))).toBe(false);
  });

  const tests = windows.tests?.steps ?? [];
  const listedRun = tests.find((step) => step.name === "Run each Windows-only test");
  const named = tests.find((step) => step.env?.TESTS !== undefined);

  it("runs only the named files and builds nothing when a call names them", () => {
    const call = { inputs: { tests: registry } };
    expect(workflowValue(windows.build?.if ?? "", call)).toBe(false);
    expect(workflowValue(listedRun?.if ?? "true", call)).toBe(false);
    expect(workflowValue(named?.if ?? "", call)).toBe(true);
  });

  it.each([
    ["a batch's call", { inputs: { tests: "" } }],
    ["a request by hand", { inputs: {} }],
  ])("runs every listed test and the build for %s", (_kind, call) => {
    expect(workflowValue(windows.build?.if ?? "", call)).toBe(true);
    expect(workflowValue(listedRun?.if ?? "true", call)).toBe(true);
    expect(workflowValue(named?.if ?? "", call)).toBe(false);
  });

  it("holds the journeys hold until it passes", () => {
    expect((ci["hold-for-journeys"] as { needs?: string[] }).needs).toContain("windows-tests");
  });
});

// The fork's CI_PULL_REQUEST_ONLY also leaves two pushed-branch jobs to their
// pull request: share-page.yml's browsers and docs-site.yml's build-and-check
// (.capabilities/ci-pull-request-only.md). Their one job-level `if:` is
// evaluated here the way ci.yml's conditions are above.
describe("share page and docs site leave a pushed branch to its pull request", () => {
  const pullRequestOnly = { CI_PULL_REQUEST_ONLY: "true" };
  const runs = (file: string, job: string, event: string, vars: Record<string, string> = {}) => {
    const condition = (loadYamlFile(file).jobs as Record<string, Job>)[job]?.if;
    return (
      condition === undefined ||
      workflowValue(condition, { github: { event_name: event }, inputs: {}, needs: {}, vars }) ===
        true
    );
  };
  const jobsUnderTest = [
    [".github/workflows/share-page.yml", "browsers"],
    [".github/workflows/docs-site.yml", "build-and-check"],
  ] as const;

  it.each(jobsUnderTest)("%s %s skips a push when CI_PULL_REQUEST_ONLY is true", (file, job) => {
    expect(runs(file, job, "push", pullRequestOnly)).toBe(false);
  });

  it.each(jobsUnderTest)(
    "%s %s runs a push when CI_PULL_REQUEST_ONLY is unset or another value",
    (file, job) => {
      expect(runs(file, job, "push")).toBe(true);
      expect(runs(file, job, "push", { CI_PULL_REQUEST_ONLY: "false" })).toBe(true);
    },
  );

  it.each(jobsUnderTest)("%s %s runs a pull request, with the variable on", (file, job) => {
    expect(runs(file, job, "pull_request", pullRequestOnly)).toBe(true);
  });
});
