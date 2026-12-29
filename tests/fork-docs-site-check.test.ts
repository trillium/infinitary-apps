import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OWN_FILES_CHECKS, pullRequestPaths } from "../scripts/own-files-checks.ts";
import { loadYamlFile } from "./helpers/releaseWorkflows";

// FORK-1729: a change to one of the fork's What's new scripts alone builds and
// checks the docs site, as a change to scripts/docs-site-whats-new.ts does
// (.capabilities/upstream-releases-credit-their-own-notes.md). A pushed branch
// reaches the check through ci.yml, which starts it when the change touches
// the pull request list (scripts/own-files-checks.ts). The publish workflow's
// lists follow that list (tests/docs-site-publish-workflow.test.ts).

type Trigger = { paths?: string[] } | null;
const check = loadYamlFile(".github/workflows/docs-site.yml") as unknown as {
  on: Record<string, Trigger>;
};

describe("the docs site's check on the fork's What's new scripts", () => {
  it.each(["scripts/fork-whats-new.ts", "scripts/fetch-upstream-release-tags.ts"])(
    "starts for a change to only %s, on a pushed branch and on a pull request",
    (script) => {
      expect(OWN_FILES_CHECKS).toContain("docs-site");
      const workflow = readFileSync(
        new URL("../.github/workflows/docs-site.yml", import.meta.url),
        "utf8",
      );
      expect(pullRequestPaths(workflow)).toContain(script);
      expect(check.on.pull_request?.paths).toContain(script);
    },
  );
});
