import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadYamlFile, workflowString, workflowValue } from "./helpers/releaseWorkflows";

// The fork's intake kind (.capabilities/intake-checks-on-the-fork-runner.md):
// LINUX_QUEUES may send four small checks that install nothing to the fork's
// own Linux runner for this project's own pull requests and the two hand
// starts, while an outside pull request and every comment keep hosted Ubuntu
// (docs/public-ci.md, "Outside contributors").
const intake = [
  "contributor-agreement.yml:check",
  "check-file-flag.yml:flag",
  "careful-review-check.yml:check",
  "fork-ledger.yml:entry",
];
const handStarted = ["check-file-flag.yml:flag", "careful-review-check.yml:check"];

const repository = "infinitary-labs/infinitary-apps";
const pull = (head: string) => ({
  repository,
  event_name: "pull_request_target",
  event: { pull_request: { number: 304, head: { repo: { full_name: head } } } },
});
const events = {
  own: pull(repository),
  outside: pull("contributor/infinitary-apps"),
  comment: {
    repository,
    event_name: "issue_comment",
    event: {
      issue: {
        number: 304,
        pull_request: { url: `https://api.github.com/repos/${repository}/pulls/304` },
      },
      comment: {
        body: "I agree that my submission is governed by the Contributor License Agreement",
      },
    },
  },
  hand: { repository, event_name: "workflow_dispatch", event: { inputs: { pull: "304" } } },
  push: { repository, event_name: "push", ref: "refs/heads/main", event: {} },
};

const workflows = new URL("../.github/workflows/", import.meta.url);
const files = readdirSync(workflows).filter((name) => name.endsWith(".yml"));

// Every kind a workflow reads from LINUX_QUEUES, from the files themselves.
const kinds = new Set(
  files.flatMap((file) =>
    [
      ...readFileSync(new URL(file, workflows), "utf8").matchAll(
        /fromJSON\(vars\.LINUX_QUEUES \|\| '\{\}'\)\.([a-z_]+)/g,
      ),
    ].flatMap((match) => (match[1] ? [match[1]] : [])),
  ),
);
const otherKinds = [...kinds].filter((kind) => kind !== "intake");
const queues = (names: string[]) =>
  JSON.stringify(Object.fromEntries(names.map((kind) => [kind, `q-${kind}`])));

type Step = { id?: string; uses?: string; if?: string; with?: Record<string, unknown> };
type Job = {
  "runs-on"?: string;
  strategy?: { matrix?: Record<string, unknown> };
  steps?: Step[];
};
const evaluate = (value: string, contexts: Record<string, unknown>) =>
  value.includes("${{") ? workflowValue(value, contexts) : value;

// Each job with a runner, once per matrix entry, as GitHub would place it.
const jobs = files.flatMap((file) => {
  const { jobs } = loadYamlFile(`.github/workflows/${file}`) as { jobs: Record<string, Job> };
  return Object.entries(jobs).flatMap(([id, job]) => {
    const runsOn = job["runs-on"];
    if (!runsOn) return [];
    const matrix = job.strategy?.matrix ?? {};
    const include = Array.isArray(matrix.include) ? (matrix.include as object[]) : [];
    const lanes =
      typeof matrix.lane === "string" ? evaluate(matrix.lane, { inputs: {}, vars: {} }) : [];
    const entries: object[] = include.length
      ? include
      : Array.isArray(lanes) && lanes.length
        ? lanes.map((lane) => ({ lane }))
        : [{}];
    return entries.map((entry) => ({
      name: `${file}:${id}`,
      entry,
      steps: job.steps ?? [],
      at: (
        github: Record<string, unknown>,
        vars: Record<string, string>,
        inputs: Record<string, unknown> = {},
      ) =>
        evaluate(runsOn, {
          vars: { MAC_QUEUES: '{"phone":"mini-mac-phone"}', ...vars },
          github,
          matrix: entry,
          inputs,
          needs: {},
        }),
    }));
  });
});

// The fork's own value of LINUX_QUEUES, as its ledger entry records it.
const forkQueues = readFileSync(
  new URL("../.capabilities/intake-checks-on-the-fork-runner.md", import.meta.url),
  "utf8",
).match(/`LINUX_QUEUES` reads `(\{[^`]*\})`/)?.[1];

describe("the fork's intake kind", () => {
  it("finds the four checks, and intake among the kinds the workflows read", () => {
    expect(kinds.has("intake")).toBe(true);
    expect(otherKinds.length).toBeGreaterThan(0);
    expect(
      [...new Set(jobs.map((job) => job.name))].filter((name) => intake.includes(name)).toSorted(),
    ).toEqual(intake.toSorted());
  });

  it("sends the four checks to its queue for this project's own pull requests and the hand starts alone", () => {
    const queue = { LINUX_QUEUES: queues(["intake"]) };
    for (const job of jobs.filter((each) => intake.includes(each.name))) {
      expect(job.at(events.own, queue), job.name).toBe("q-intake");
      expect(job.at(events.outside, queue), job.name).toBe("ubuntu-24.04");
      expect(job.at(events.comment, queue), job.name).toBe("ubuntu-24.04");
      expect(job.at(events.hand, queue), job.name).toBe(
        handStarted.includes(job.name) ? "q-intake" : "ubuntu-24.04",
      );
      // Every other variable leaves them on hosted Ubuntu, and LINUX_RUNNER
      // never moves them.
      const elsewhere: Record<string, string>[] = [
        {},
        { LINUX_QUEUES: "{}" },
        { LINUX_RUNNER: "shell-pc-linux" },
        { LINUX_QUEUES: queues(otherKinds), LINUX_RUNNER: "shell-pc-linux" },
        ...otherKinds.map((kind) => ({ LINUX_QUEUES: queues([kind]) })),
      ];
      for (const vars of elsewhere)
        for (const [event, github] of Object.entries(events))
          expect(job.at(github, vars), `${job.name} ${event} ${JSON.stringify(vars)}`).toBe(
            "ubuntu-24.04",
          );
      // An outside pull request stays hosted even when the variables name every kind.
      expect(
        job.at(events.outside, {
          LINUX_QUEUES: queues([...kinds]),
          LINUX_RUNNER: "shell-pc-linux",
        }),
        job.name,
      ).toBe("ubuntu-24.04");
    }
  });

  it("moves no other job when LINUX_QUEUES names intake", () => {
    const pairs: [Record<string, string>, Record<string, string>][] = [
      [{}, { LINUX_QUEUES: queues(["intake"]) }],
      [
        { LINUX_RUNNER: "shell-pc-linux" },
        { LINUX_RUNNER: "shell-pc-linux", LINUX_QUEUES: queues(["intake"]) },
      ],
      [{ LINUX_QUEUES: queues(otherKinds) }, { LINUX_QUEUES: queues([...kinds]) }],
    ];
    for (const job of jobs.filter((each) => !intake.includes(each.name)))
      for (const [event, github] of Object.entries(events))
        for (const [without, withIntake] of pairs)
          expect(
            job.at(github, withIntake),
            `${job.name} ${JSON.stringify(job.entry)} ${event} ${JSON.stringify(withIntake)}`,
          ).toEqual(job.at(github, without));
  });

  // DOTF-1351: a second runner takes the small checks, so a chooser holding the first one for minutes
  // never makes them wait.
  it("sends the choosers to the gate label and every small kind to the light label", () => {
    const queues = JSON.parse(forkQueues ?? "{}") as Record<string, string>;
    expect(queues).toEqual({
      light_gate: "fork-linux-light",
      intake: "fork-linux-light",
      gate: "fork-linux-gate",
    });
  });

  // The fork's runner reuses one working copy, and a full checkout there after
  // a non-cone sparse one keeps that job's patterns and lacks most of the tree.
  it("checks out only named paths, without cone mode, in every job the fork's runner can take", () => {
    expect(forkQueues).toBeDefined();
    const vars = { LINUX_QUEUES: forkQueues ?? "{}" };
    const labels = new Set(Object.values(JSON.parse(vars.LINUX_QUEUES) as Record<string, string>));
    const taken = jobs.filter((job) =>
      Object.values(events).some((github) => labels.has(String(job.at(github, vars)))),
    );
    // The gate kind moves the journeys chooser and the phone request, so the value must name it.
    expect(taken.map((job) => job.name)).toEqual(
      expect.arrayContaining([...intake, "journeys.yml:choose-journeys", "phone.yml:request"]),
    );
    // phone.yml's request job takes every call its whole checkout runs for on hosted
    // Ubuntu: the release's call (one with a source commit) and a wait-clock or tool
    // request. A call by another workflow runs that checkout too, so every workflow
    // that calls phone.yml must pass a source commit. Only that one step, with that
    // exact condition, is exempt, and its own second try, which runs only once that
    // step failed; any other full checkout fails.
    const callers = files.flatMap((file) =>
      Object.entries(
        (
          loadYamlFile(`.github/workflows/${file}`) as {
            jobs: Record<string, { uses?: string; with?: Record<string, unknown> }>;
          }
        ).jobs,
      ).filter(([, job]) => job.uses === "./.github/workflows/phone.yml"),
    );
    expect(callers.length).toBeGreaterThan(0);
    for (const [id, caller] of callers) expect(caller.with?.source_commit, id).toBeTruthy();
    const wholeCalls = [
      { source_commit: "0123456789abcdef0123456789abcdef01234567" },
      { waits: true },
      { tools: true },
    ];
    const wholeCheckout =
      "inputs.evidence_run == '' && (github.event_name != 'workflow_dispatch' || inputs.source_commit != '' || inputs.waits || inputs.tools)";
    const wholeAgain = "${{ !cancelled() && steps.source-checkout.outcome == 'failure' }}";
    const isWhole = (job: (typeof taken)[number], step: Step) =>
      step.if === wholeCheckout ||
      (step.if === wholeAgain &&
        job.steps.find((each) => each.id === "source-checkout")?.if === wholeCheckout);
    const onlyHosted = (job: (typeof taken)[number], step: Step) =>
      job.name === "phone.yml:request" &&
      isWhole(job, step) &&
      wholeCalls.every((call) => !labels.has(String(job.at(events.hand, vars, call))));
    for (const job of taken)
      for (const step of job.steps.filter(
        (each) => each.uses?.startsWith("actions/checkout@") && !onlyHosted(job, each),
      ))
        expect(
          {
            paths: typeof step.with?.["sparse-checkout"] === "string",
            cone: step.with?.["sparse-checkout-cone-mode"],
          },
          job.name,
        ).toEqual({ paths: true, cone: false });
  });
});

// An own pull request's agreement runs take the fork's runner while every
// comment's run stays hosted, so the two must not share a concurrency group,
// or a queued comment run holds the next push's run; an outside pull
// request's push still waits for its comments, since a comment may accept
// (.capabilities/intake-checks-on-the-fork-runner.md).
describe("the contributor agreement's concurrency group", () => {
  const { concurrency } = loadYamlFile(".github/workflows/contributor-agreement.yml") as {
    concurrency: { group: string };
  };
  const group = (github: Record<string, unknown>) => workflowString(concurrency.group, { github });
  const otherOwn = {
    ...events.own,
    event: { pull_request: { number: 305, head: { repo: { full_name: repository } } } },
  };

  it("keeps an own pull request's runs apart from its comments' and other pull requests' runs", () => {
    expect(group(events.own)).not.toBe(group(events.comment));
    expect(group(events.own)).not.toBe(group(otherOwn));
  });

  it("keeps an outside pull request's runs in the group its comments wait in", () => {
    expect(group(events.outside)).toBe(group(events.comment));
  });
});
