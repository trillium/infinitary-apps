import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync as read, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkScripts } from "../scripts/check-changed.ts";
import { mayKeepName, newFileProblems, upstreamFiles } from "../scripts/fork_name_check.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

/**
 * The new-file name check (scripts/fork_name_check.ts). The captain's words: "I think
 * that we should make a code change to all of our fork additions that we should name
 * them explicitly with the fork prefix". The task's ask: a file a branch adds that
 * upstream's tree lacks fails unless its name starts with fork_ or it is a record or a
 * fixed name, and the message names the fork_ name and the one command that renames it.
 */
// The test chooser counts every path a test writes out as a file it reads, so a sample upstream
// path here makes this file run when that file changes. src/core/services.ts stays out:
// tests/unit-reach.test.ts holds its readers to those of the owners split out of it.
const UPSTREAM = new Set(["src/core/orchestrator/cardService.ts"]);

describe("a file a branch adds", () => {
  it("fails when upstream lacks it and it has no fork_ name, naming the new name and the command", () => {
    expect(newFileProblems(["src/core/gadgetTools.ts"], () => UPSTREAM)).toEqual([
      "src/core/gadgetTools.ts is a file the fork adds, so its name starts with fork_: src/core/fork_gadgetTools.ts. Rename it with: node scripts/fork_rename.ts src/core/gadgetTools.ts",
    ]);
    expect(newFileProblems(["scripts/fork-gadget.mjs"], () => UPSTREAM)[0]).toContain(
      "scripts/fork_gadget.mjs",
    );
  });

  it("passes when it starts with fork_, sits in a fork_ folder or upstream has it", () => {
    const added = [
      "src/core/fork_gadgetTools.ts",
      "vendor/fork_engine/a.ts",
      "src/core/orchestrator/cardService.ts",
    ];
    expect(newFileProblems(added, () => UPSTREAM)).toEqual([]);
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
      "ios/App/Assets.xcassets/AppIcon.appiconset/Contents.json",
      "ios/App/Assets.xcassets/AppIcon.appiconset/icon-1024.png",
      "src/shared/Thing.generated.ts",
    ])
      expect(mayKeepName(path), path).toBe(true);
    expect(mayKeepName("docs/new-page.md")).toBe(false);
    // The plan keeps only the app icon sets' names, not every picture or font.
    expect(mayKeepName("resources/icons/app.icns")).toBe(false);
    expect(mayKeepName("resources/fonts/Face.woff2")).toBe(false);
  });

  it("reads upstream's tree only when an added file lacks the prefix", () => {
    const unread = () => {
      throw new Error("upstream's tree was read");
    };
    expect(
      newFileProblems(["src/core/fork_gadgetTools.ts", "release-notes/changes/a.json"], unread),
    ).toEqual([]);
    expect(() => newFileProblems(["src/core/gadgetTools.ts"], unread)).toThrow(
      "upstream's tree was read",
    );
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

describe("a clone that lacks the upstream commit", () => {
  it("reads the trees through a throwaway repository and leaves the clone whole and unshallow", () => {
    const run = (cwd: string, ...args: string[]) =>
      execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "T",
          GIT_AUTHOR_EMAIL: "t@example.com",
          GIT_COMMITTER_NAME: "T",
          GIT_COMMITTER_EMAIL: "t@example.com",
        },
      }).trim();
    const dir = scratchDir("fork-name-check-test-");
    const remote = join(dir, "upstream");
    const clone = join(dir, "clone");
    for (const root of [remote, clone]) {
      mkdirSync(root);
      run(root, "init", "-q", "-b", "main");
    }
    run(remote, "config", "uploadpack.allowAnySHA1InWant", "true");
    run(remote, "config", "uploadpack.allowFilter", "true");
    mkdirSync(join(remote, "src"));
    writeFileSync(join(remote, "src/a.ts"), "export const a = 1;\n");
    run(remote, "add", "-A");
    run(remote, "commit", "-q", "-m", "upstream");
    const commit = run(remote, "rev-parse", "HEAD");
    const config = read(join(clone, ".git/config"), "utf8");
    const cwd = process.cwd();
    process.chdir(clone);
    try {
      expect(upstreamFiles(commit, `file://${remote}`)).toEqual({ files: new Set(["src/a.ts"]) });
    } finally {
      process.chdir(cwd);
    }
    expect(read(join(clone, ".git/config"), "utf8")).toBe(config);
    expect(() => run(clone, "cat-file", "-e", commit)).toThrow();
  });
});
