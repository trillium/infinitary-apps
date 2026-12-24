import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadYamlFile, workflowString, workflowValue } from "./helpers/releaseWorkflows";

// The fork's affected_journeys kind (.capabilities/mac-journeys-on-the-fork-macs.md):
// GitHub seldom places the fork's macos-15 jobs, so the branch check's
// "Journeys the change requests" stayed red with no step run. With MAC_QUEUES
// naming the kind, journeys.yml's Mac part asks for the fork's own Mac
// wherever it would ask for macos-15, while a hosted call, a request's
// mac_runner and a project-Mac part's journeys kind or MAC_RUNNER come first.

type Job = { "runs-on"?: string; strategy?: { matrix?: Record<string, unknown> } };
const workflows = new URL("../.github/workflows/", import.meta.url);
const files = readdirSync(workflows).filter((name) => name.endsWith(".yml"));
const jobsOf = (file: string) =>
  (loadYamlFile(`.github/workflows/${file}`) as { jobs: Record<string, Job> }).jobs;
const macPart = jobsOf("journeys.yml")["affected-journeys"]?.["runs-on"] ?? "";

// The fork's own value of MAC_QUEUES, as its ledger entry records it, and the
// label it names for the kind.
const forkQueues =
  readFileSync(
    new URL("../.capabilities/mac-journeys-on-the-fork-macs.md", import.meta.url),
    "utf8",
  ).match(/`MAC_QUEUES` reads `(\{[^`]*\})`/)?.[1] ?? "{}";
const forkLabel: unknown = JSON.parse(forkQueues).affected_journeys;

/** The placement journeys-list hands on, with the choose-journeys action's own keys. */
const placement = (projectMac: boolean) =>
  JSON.stringify({
    count: "1",
    files: projectMac ? "tests/e2e/ambient-music.spec.ts" : "tests/e2e/window-wash.spec.ts",
    "project-mac": String(projectMac),
    "linux-count": "1",
    linux: JSON.stringify({ include: [{ part: 1, lane: "serial", files: "", farLinux: false }] }),
    proves: "true",
    journeys: "1",
  });

/** journeys.yml's contexts for a request, which chooses in its own job, and for the branch check's call. */
const ways = {
  request: (projectMac: boolean, inputs: Record<string, unknown> = {}) => ({
    inputs: { placement: "", hosted: false, mac_runner: "", ...inputs },
    needs: {
      "choose-journeys": { result: "success", outputs: { "project-mac": String(projectMac) } },
    },
  }),
  branchCheck: (projectMac: boolean, inputs: Record<string, unknown> = {}) => ({
    inputs: { placement: placement(projectMac), hosted: false, mac_runner: "", ...inputs },
    needs: { "choose-journeys": { result: "skipped", outputs: {} } },
  }),
};
const runner = (contexts: ReturnType<typeof ways.request>, vars: Record<string, string>) =>
  workflowValue(macPart, { ...contexts, vars });

describe("the fork's affected_journeys kind", () => {
  it.each([
    ["request", "no project-Mac journey", ways.request(false)],
    ["request", "a project-Mac journey", ways.request(true)],
    ["branch check", "no project-Mac journey", ways.branchCheck(false)],
    ["branch check", "a project-Mac journey", ways.branchCheck(true)],
  ] as const)("sends a %s's Mac part holding %s to the fork's Mac", (_way, _part, contexts) => {
    expect(runner(contexts, { MAC_QUEUES: forkQueues })).toBe(forkLabel);
  });

  it.each([
    ["unset", {}],
    ["left out", { MAC_QUEUES: '{"phone":"mini-mac-phone"}' }],
    ["empty", { MAC_QUEUES: '{"phone":"mini-mac-phone","affected_journeys":""}' }],
  ] as const)("keeps GitHub's macos-15 for every part while the kind is %s", (_how, vars) => {
    for (const contexts of [
      ways.request(false),
      ways.request(true),
      ways.branchCheck(false),
      ways.branchCheck(true),
    ]) {
      expect(runner(contexts, vars)).toBe("macos-15");
    }
  });

  it("keeps a hosted call on macos-15, so an outside contributor's run never reaches the fork's Mac", () => {
    const vars = { MAC_QUEUES: forkQueues, MAC_RUNNER: "mini-mac-any" };
    for (const make of [ways.request, ways.branchCheck]) {
      for (const projectMac of [false, true]) {
        expect(runner(make(projectMac, { hosted: true, mac_runner: "q-asked" }), vars)).toBe(
          "macos-15",
        );
      }
    }
  });

  it("puts a request's own mac_runner first", () => {
    const vars = { MAC_QUEUES: forkQueues };
    expect(runner(ways.request(false, { mac_runner: "macos-15-intel" }), vars)).toBe(
      "macos-15-intel",
    );
    expect(runner(ways.request(true, { mac_runner: "macos-15-intel" }), vars)).toBe(
      "macos-15-intel",
    );
  });

  it("leaves a project-Mac part on the journeys kind or MAC_RUNNER where either is named", () => {
    const named = JSON.parse(forkQueues);
    const withJourneys = { MAC_QUEUES: JSON.stringify({ ...named, journeys: "q-journeys" }) };
    const withRunner = { MAC_QUEUES: forkQueues, MAC_RUNNER: "mini-mac-any" };
    for (const make of [ways.request, ways.branchCheck]) {
      expect(runner(make(true), withJourneys)).toBe("q-journeys");
      expect(runner(make(true), withRunner)).toBe("mini-mac-any");
      // An ordinary part never read those two, so it keeps the fork's Mac.
      expect(runner(make(false), withJourneys)).toBe(forkLabel);
      expect(runner(make(false), withRunner)).toBe(forkLabel);
    }
  });

  it("moves no other job when MAC_QUEUES names it", () => {
    const without = JSON.stringify({ ...JSON.parse(forkQueues), affected_journeys: "" });
    const moved: string[] = [];
    for (const file of files) {
      for (const [id, job] of Object.entries(jobsOf(file))) {
        const runsOn = job["runs-on"];
        if (typeof runsOn !== "string" || !runsOn.includes("${{")) continue;
        const matrix = job.strategy?.matrix ?? {};
        const [key, values] = Object.entries(matrix)[0] ?? [];
        // A one-key matrix such as verify's lanes, read with and without the kind.
        const entries =
          key && typeof values === "string" && values.includes("${{") && !values.includes("needs.")
            ? [
                ...new Set(
                  [without, forkQueues].flatMap(
                    (MAC_QUEUES) =>
                      workflowValue(values, { inputs: {}, vars: { MAC_QUEUES } }) as unknown[],
                  ),
                ),
              ].map((value) => ({ [key]: value }))
            : [{}];
        for (const entry of entries) {
          const at = (MAC_QUEUES: string) =>
            workflowString(runsOn, {
              github: {},
              inputs: {},
              matrix: entry,
              needs: { "choose-journeys": { outputs: { "project-mac": "false" } } },
              vars: { MAC_QUEUES },
            });
          if (at(without) !== at(forkQueues)) moved.push(`${file}:${id}`);
        }
      }
    }
    expect(moved).toEqual(["journeys.yml:affected-journeys"]);
  });
});
