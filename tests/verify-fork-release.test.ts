import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { forkArtifactProblems, forkVersionProblems, run } from "../scripts/verify-fork-release.mjs";
import { scratchDir } from "./helpers/scratchDirs.ts";

const SOURCE = "a".repeat(40);
const MAIN = "b".repeat(40);
const good = {
  version: "0.8.16+20261218.1430",
  source: SOURCE,
  main: MAIN,
  packaged: { version: "0.8.16+20261218.1430" },
  selfMap: { commit: SOURCE },
  contains: () => true,
};

describe("fork release gates", () => {
  it("accepts a fork stable and a fork alpha", () => {
    expect(forkVersionProblems("0.8.16+20261218.1430")).toEqual([]);
    expect(forkVersionProblems("0.8.16-alpha.113+20261218.0005")).toEqual([]);
  });

  // A fork build is named by upstream's version and its own date and 24-hour time: an
  // upstream-looking number, the older counted name and a time that cannot be are refused.
  it.each([
    "0.8.16",
    "0.8.16-alpha.113",
    "0.8.14-alpha.113-1",
    "0.8.16-fork",
    "0.8.16-fork.2",
    "0.8.16-alpha.113.fork.1",
    "0.8.16+20261318.1430",
    "0.8.16+20261218.2430",
    "0.8.16+20261218.1430.4df0843cc",
  ])("refuses the version %s", (version) => {
    expect(forkVersionProblems(version)).toHaveLength(1);
  });

  it("passes a fork's own build of its source", () => {
    expect(forkArtifactProblems(good)).toEqual([]);
  });

  it("refuses an upstream installer published under the fork's name", () => {
    const upstream = forkArtifactProblems({
      ...good,
      packaged: { version: "0.8.16" },
      selfMap: { commit: "c".repeat(40) },
    });
    expect(upstream.join("\n")).toMatch(/packaged app's version is 0\.8\.16/);
    expect(upstream.join("\n")).toMatch(/built from c+, not the release's source/);
  });

  it("refuses a build whose source lacks fork main's commit", () => {
    const problems = forkArtifactProblems({ ...good, contains: () => false });
    expect(problems.join("\n")).toMatch(/does not contain the fork's main commit/);
  });

  it("refuses an unreadable package", () => {
    expect(forkArtifactProblems({ ...good, packaged: null, selfMap: null })).toHaveLength(2);
  });
});

// A refusal names why app.asar could not be read, so a reader that cannot run
// is told apart from a build that is not the release's.
describe("the fork gate on an app.asar it cannot read", () => {
  it("says why", () => {
    const app = join(scratchDir("fork-gate-app-"), "Infinitary.app");
    const resources = join(app, "Contents", "Resources");
    mkdirSync(resources, { recursive: true });
    writeFileSync(join(resources, "app.asar"), "not an archive");

    const problems = run([
      "artifact",
      app,
      "--version",
      "0.8.17+20261218.1430",
      "--source",
      SOURCE,
    ]).join("\n");

    expect(problems).toMatch(/packaged app's version is unreadable/);
    expect(problems).toMatch(/package\.json could not be read from app\.asar: \S/);
  });
});
