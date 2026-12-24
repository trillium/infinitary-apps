import { describe, expect, it } from "vitest";
import { STATUS } from "../scripts/journey-status.ts";
import {
  githubScript,
  loadYamlFile,
  workflowString,
  workflowValue,
} from "./helpers/releaseWorkflows";

// FORK-1625: with the fork's CI_PULL_REQUEST_ONLY on, a pull request's check
// reading keeps none of its branch push's jobs, so a push whose journeys
// failed, or whose journeys list failed, held nothing there and the pull
// request read green on its own checks. On such a push hold-for-journeys
// posts "Journeys the change requests" failed in both cases, replacing the
// pending status journeys-list posted; everywhere else it keeps upstream's
// condition (.capabilities/ci-pull-request-only.md).

type Step = { name?: string; env?: Record<string, string>; with?: { script?: string } };
type Job = { if?: string; needs?: string[]; steps?: Step[] };
const ci = loadYamlFile(".github/workflows/ci.yml").jobs as Record<string, Job>;
const hold = ci["hold-for-journeys"];
const step = hold?.steps?.[0];

// The version, push run and pending status of the push that held pull request
// #329 by hand: GitHub's reading of 47b8294f12 while run 51513330473 was queued.
const HEAD = "47b8294f12c3d83edded7cbbdad09d5c4b356f50";
const RUN = 51513330473;
const RUN_PAGE = "https://github.com/trillium/infinitary-apps/actions/runs/51513330473";
const PENDING = {
  context: STATUS,
  state: "pending",
  description:
    "Waits for the branch push's journeys run 51513330473, which posts this status when it ends",
  target_url: RUN_PAGE,
};

// The jobs hold-for-journeys waits on that a push skips when the variable is on.
const SKIPPED_ON_PUSH = [
  "code-checks",
  "reached-tests",
  "reached-tests-parts",
  "reached-tests-wide-parts",
  "browser-tests",
  "build",
];

type Push = {
  event?: string;
  /** CI_PULL_REQUEST_ONLY's value; null leaves the variable unset. */
  variable?: string | null;
  /** journeys-list's result, and how many journeys it held for (empty when it named none). */
  list?: string;
  journeys?: string;
  /** The journeys call's result. */
  call?: string;
  /** The other branch check jobs' result: skipped on a push with the variable on. */
  others?: string;
  runCancelled?: boolean;
};

function contexts({
  event = "push",
  variable = "true",
  list = "success",
  journeys = "3",
  call = "success",
  others = variable === "true" && event === "push" ? "skipped" : "success",
}: Push) {
  return {
    github: { event_name: event },
    vars: variable === null ? {} : { CI_PULL_REQUEST_ONLY: variable },
    needs: {
      ...Object.fromEntries(SKIPPED_ON_PUSH.map((id) => [id, { result: others, outputs: {} }])),
      "journeys-list": {
        result: list,
        outputs: journeys ? { journeys, "journeys-head": HEAD } : {},
      },
      journeys: { result: call, outputs: {} },
    },
  };
}

const holds = (push: Push) =>
  workflowValue(hold?.if ?? "", contexts(push), {
    success: false,
    failure: false,
    always: true,
    cancelled: push.runCancelled ?? false,
  });

type Posted = { owner: string; repo: string; sha: string; state: string; context: string };

/** Run the job's script as GitHub runs it after `push`, reading `statuses` on the head. */
async function holdScript(push: Push, statuses: object[]) {
  const env = Object.fromEntries(
    Object.entries(step?.env ?? {}).map(([name, value]) => [
      name,
      workflowString(value, contexts(push)),
    ]),
  );
  const read: string[] = [];
  const posted: Posted[] = [];
  const github = {
    rest: {
      repos: {
        getCombinedStatusForRef: async ({ ref }: { ref: string }) => {
          read.push(ref);
          return { data: { statuses } };
        },
        createCommitStatus: async (status: Posted) => {
          posted.push(status);
        },
      },
    },
  };
  const context = {
    repo: { owner: "trillium", repo: "infinitary-apps" },
    sha: HEAD,
    runId: RUN,
    serverUrl: "https://github.com",
  };
  await githubScript(step?.with?.script ?? "", ["github", "context", "core", "process"])(
    github,
    context,
    { info: () => {} },
    { env },
  );
  return { read, posted };
}

describe("hold-for-journeys on a push with CI_PULL_REQUEST_ONLY on (ci.yml)", () => {
  it("holds a push whose journeys failed or were cancelled", () => {
    expect(holds({ call: "failure" })).toBe(true);
    expect(holds({ call: "cancelled" })).toBe(true);
  });

  it("holds a push whose journeys list failed or was cancelled before it named any", () => {
    expect(holds({ list: "failure", journeys: "", call: "skipped" })).toBe(true);
    expect(holds({ list: "cancelled", journeys: "", call: "skipped" })).toBe(true);
  });

  it("still holds a push whose journeys passed, and none whose list named none", () => {
    expect(holds({})).toBe(true);
    // An empty list, a proof that already holds, or a branch left to its batch.
    expect(holds({ journeys: "", call: "skipped" })).toBe(false);
  });

  it("posts nothing once the whole run is cancelled, as a newer push cancels it", () => {
    expect(holds({ call: "cancelled", runCancelled: true })).toBe(false);
  });

  it("keeps upstream's condition when the variable is unset or another value, and on a request by hand", () => {
    for (const variable of [null, "false"]) {
      expect(holds({ variable, call: "failure" })).toBe(false);
      expect(holds({ variable, list: "failure", journeys: "" })).toBe(false);
      expect(holds({ variable })).toBe(true);
    }
    expect(holds({ event: "workflow_dispatch", call: "failure" })).toBe(false);
    expect(holds({ event: "workflow_dispatch", list: "failure", journeys: "" })).toBe(false);
  });

  it("turns the pending status failed after failed journeys, naming the run", async () => {
    const { read, posted } = await holdScript({ call: "failure" }, [PENDING]);
    expect(read).toEqual([HEAD]);
    expect(posted).toEqual([
      {
        owner: "trillium",
        repo: "infinitary-apps",
        sha: HEAD,
        state: "failure",
        context: STATUS,
        description:
          "The 3 journeys the change requests did not pass in run 51513330473; rerun its failed jobs or push a fix",
        target_url: RUN_PAGE,
      },
    ]);
  });

  it("holds the pushed commit failed after a journeys list that named no version", async () => {
    const { read, posted } = await holdScript(
      { list: "failure", journeys: "", call: "skipped" },
      [],
    );
    expect(read).toEqual([HEAD]);
    expect(posted).toEqual([
      {
        owner: "trillium",
        repo: "infinitary-apps",
        sha: HEAD,
        state: "failure",
        context: STATUS,
        description: "The journeys list did not finish in run 51513330473; rerun its failed jobs",
        target_url: RUN_PAGE,
      },
    ]);
  });

  it("leaves a success the journeys run posted", async () => {
    const proved = {
      context: STATUS,
      state: "success",
      description: "Run 51513330473 passed the 3 journeys the change requests",
      target_url: RUN_PAGE,
    };
    expect((await holdScript({}, [proved])).posted).toEqual([]);
    expect((await holdScript({ call: "failure" }, [proved])).posted).toEqual([]);
  });

  it("posts upstream's request words, with no link, after journeys that passed without proving", async () => {
    const { posted } = await holdScript({ variable: null }, []);
    expect(posted).toEqual([
      {
        owner: "trillium",
        repo: "infinitary-apps",
        sha: HEAD,
        state: "failure",
        context: STATUS,
        description:
          "Request journeys.yml for the 3 journeys affected-journeys.ts --request lists at this version",
      },
    ]);
  });
});

// The switch scripts/journey-status.ts reads before it posts the pending
// status; tests/journey-status-git.test.ts runs the script with it on and off.
describe("journeys-list's switch for the pending status (ci.yml)", () => {
  const listStep = ci["journeys-list"]?.steps?.find((found) => found.name === STATUS);
  const pending = (event_name: string, vars: Record<string, string>) =>
    workflowString(listStep?.env?.HOLD_PENDING ?? "", { github: { event_name }, vars });

  it("turns it on for a push with CI_PULL_REQUEST_ONLY true", () => {
    expect(pending("push", { CI_PULL_REQUEST_ONLY: "true" })).toBe("true");
  });

  it("leaves it off when the variable is unset or another value, and on a request by hand", () => {
    expect(pending("push", {})).toBe("false");
    expect(pending("push", { CI_PULL_REQUEST_ONLY: "false" })).toBe("false");
    expect(pending("workflow_dispatch", { CI_PULL_REQUEST_ONLY: "true" })).toBe("false");
  });
});
