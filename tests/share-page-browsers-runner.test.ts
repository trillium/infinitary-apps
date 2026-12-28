import { describe, expect, it } from "vitest";
import { loadYamlFile, workflowValue } from "./helpers/releaseWorkflows";

// The fork's browsers kind (.capabilities/share-page-browsers-kind.md): the
// shared card page's browsers job reads LINUX_QUEUES's browsers kind for this
// project's own pushes and pull requests, while an outside pull request and an
// unset kind keep GitHub's hosted Ubuntu (docs/testing.md, "Each Linux job's kind").
const repository = "infinitary-labs/infinitary-apps";
const runsOn = (
  loadYamlFile(".github/workflows/share-page.yml") as {
    jobs: { browsers: { "runs-on": string } };
  }
).jobs.browsers["runs-on"];

const pullRequest = (headRepo: string) => ({
  repository,
  event_name: "pull_request",
  event: { pull_request: { number: 304, head: { repo: { full_name: headRepo } } } },
});
const push = { repository, event_name: "push", ref: "refs/heads/main", event: {} };
const queues = (value: string): Record<string, string> => ({ LINUX_QUEUES: value });
const label = (github: Record<string, unknown>, vars: Record<string, string>) =>
  workflowValue(runsOn, { github, vars, inputs: {}, needs: {}, matrix: {} });

describe("share-page.yml's browsers job", () => {
  it("takes the browsers kind's queue for this project's own pull request and push", () => {
    const vars = queues(JSON.stringify({ browsers: "q-browsers" }));
    expect(label(pullRequest(repository), vars)).toBe("q-browsers");
    expect(label(push, vars)).toBe("q-browsers");
  });

  it("keeps an outside pull request on hosted Ubuntu whatever LINUX_QUEUES names", () => {
    const outside = pullRequest("contributor/infinitary-apps");
    expect(label(outside, {})).toBe("ubuntu-24.04");
    expect(label(outside, queues(JSON.stringify({ browsers: "q-browsers" })))).toBe("ubuntu-24.04");
  });

  it("stays on hosted Ubuntu while the kind is unset, empty or another kind", () => {
    const unnamed: Record<string, string>[] = [
      {},
      queues(""),
      queues("{}"),
      queues(JSON.stringify({ light: "q-light", ci: "q-ci" })),
      { LINUX_RUNNER: "shell-pc-linux" },
    ];
    for (const vars of unnamed) {
      expect(label(pullRequest(repository), vars)).toBe("ubuntu-24.04");
      expect(label(push, vars)).toBe("ubuntu-24.04");
    }
  });
});
