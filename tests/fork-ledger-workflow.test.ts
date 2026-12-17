import { describe, expect, it } from "vitest";
import { runJobNames, runJobs } from "./helpers/ciJobNames";
import { loadYamlFile } from "./helpers/releaseWorkflows";

// The captain: "Build a script for them", the fork's naming commits. The task's goal: "a fork-only
// workflow on push to main" names each landed commit, "with a pull request check that a feature
// change edits its entry". The scripts' own tests are in .capabilities/test.

const FILE = "fork-ledger.yml";
const started = (repository: string, event_name: string) =>
  runJobNames(FILE, { github: { event_name, repository } });

describe("the fork's ledger workflow", () => {
  it("names on a push and checks on a pull request, in the fork alone", () => {
    expect(started("trillium/infinitary-apps", "push")).toEqual([
      "Main push · Name landed commits in the fork's ledger",
    ]);
    expect(started("trillium/infinitary-apps", "pull_request")).toEqual([
      "Pull request · Fork ledger entry",
    ]);
    for (const event of ["push", "pull_request"])
      expect(started("infinitary-labs/infinitary-apps", event)).toEqual([]);
  });

  it("starts on main's pushes alone, and lets no pull request's code hold a token that writes", () => {
    const workflow = loadYamlFile(`.github/workflows/${FILE}`) as unknown as {
      on: Record<string, { branches?: string[] } | null>;
      permissions: Record<string, string>;
    };
    expect(Object.keys(workflow.on).toSorted()).toEqual(["pull_request", "push"]);
    expect(workflow.on.push?.branches).toEqual(["main"]);

    const granted = (event_name: string) =>
      runJobs(FILE, { github: { event_name, repository: "trillium/infinitary-apps" } }).map(
        ({ job }) => (job as { permissions?: unknown }).permissions ?? workflow.permissions,
      );
    expect(granted("push")).toEqual([{ contents: "write" }]);
    expect(granted("pull_request")).toEqual([{ contents: "read" }]);
  });
});
