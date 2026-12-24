import { describe, expect, it } from "vitest";
import { loadYamlFile } from "./helpers/releaseWorkflows";

// FORK-1729: a change to one of the fork's What's new scripts alone builds and
// checks the docs site, as a change to scripts/docs-site-whats-new.ts does
// (.capabilities/upstream-releases-credit-their-own-notes.md). The publish
// workflow's lists follow the check's push list
// (tests/docs-site-publish-workflow.test.ts).

type Trigger = { paths?: string[] } | null;
const check = loadYamlFile(".github/workflows/docs-site.yml") as unknown as {
  on: Record<string, Trigger>;
};

describe("the docs site's check on the fork's What's new scripts", () => {
  it.each(["scripts/fork-whats-new.ts", "scripts/fetch-upstream-release-tags.ts"])(
    "starts for a change to only %s, on a pushed branch and on a pull request",
    (script) => {
      expect(check.on.push?.paths).toContain(script);
      expect(check.on.pull_request?.paths).toContain(script);
    },
  );
});
