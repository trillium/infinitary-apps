import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkScripts } from "../scripts/check-changed.ts";
import { mayKeepName, newFileProblems } from "../scripts/fork_name_check.ts";

/**
 * The new-file name check (scripts/fork_name_check.ts). The captain's words: "I think
 * that we should make a code change to all of our fork additions that we should name
 * them explicitly with the fork prefix". The task's ask: a file a branch adds that
 * upstream's tree lacks fails unless its name starts with fork_ or it is a record or a
 * fixed name, and the message names the fork_ name and the one command that renames it.
 */
const UPSTREAM = new Set(["src/core/services.ts", "src/core/orchestrator/cardService.ts"]);

describe("a file a branch adds", () => {
  it("fails when upstream lacks it and it has no fork_ name, naming the new name and the command", () => {
    expect(newFileProblems(["src/core/connectorTools.ts"], UPSTREAM)).toEqual([
      "src/core/connectorTools.ts is a file the fork adds, so its name starts with fork_: src/core/fork_connectorTools.ts. Rename it with: node scripts/fork_rename.ts src/core/connectorTools.ts",
    ]);
    expect(newFileProblems(["scripts/fork-release.mjs"], UPSTREAM)[0]).toContain(
      "scripts/fork_release.mjs",
    );
  });

  it("passes when it starts with fork_, sits in a fork_ folder or upstream has it", () => {
    const added = [
      "src/core/fork_connectorTools.ts",
      "vendor/fork_engine/a.ts",
      "src/core/services.ts",
    ];
    expect(newFileProblems(added, UPSTREAM)).toEqual([]);
  });

  it("passes for a record and for a name something else fixes", () => {
    for (const path of [
      "release-notes/changes/some-change.json",
      "src/shared/contract-changes/add-thing.json",
      "src/core/prompts/contract-revisions/0099-thing.md",
      ".capabilities/some-entry.md",
      "src/shared/i18n/messages/de/client.json",
      "src/panels/knowledge/index.ts",
      "src/panels/knowledge/manifest.json",
      "resources/icons/app.icns",
      "src/shared/Thing.generated.ts",
    ])
      expect(mayKeepName(path), path).toBe(true);
    expect(mayKeepName("docs/new-page.md")).toBe(false);
  });
});

describe("the branch check", () => {
  it("is one of the scripts pnpm check:changed runs, from pnpm check", () => {
    const scripts = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ).scripts;
    expect(checkScripts(scripts.check).map(([script]) => script)).toContain(
      "scripts/fork_name_check.ts",
    );
  });
});
