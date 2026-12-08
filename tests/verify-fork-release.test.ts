import { describe, expect, it } from "vitest";
import { forkArtifactProblems, forkVersionProblems } from "../scripts/verify-fork-release.mjs";

const SOURCE = "a".repeat(40);
const MAIN = "b".repeat(40);
const good = {
  version: "0.8.16-fork.2",
  source: SOURCE,
  main: MAIN,
  packaged: { version: "0.8.16-fork.2" },
  selfMap: { commit: SOURCE },
  contains: () => true,
};

describe("fork release gates", () => {
  it("accepts a fork stable and a fork alpha", () => {
    expect(forkVersionProblems("0.8.16-fork.2")).toEqual([]);
    expect(forkVersionProblems("0.8.16-alpha.113.fork.1")).toEqual([]);
  });

  it.each(["0.8.16", "0.8.16-alpha.113", "0.8.14-alpha.113-1", "0.8.16-fork", "0.8.16-fork.0"])(
    "refuses the upstream-looking version %s",
    (version) => {
      expect(forkVersionProblems(version)).toHaveLength(1);
    },
  );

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
