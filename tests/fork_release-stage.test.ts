import { describe, expect, it } from "vitest";
import { releaseStage } from "../scripts/fork_release-stage.ts";
import { readReleaseStage } from "../scripts/fork-release.mjs";
import { gatesAt, home } from "./helpers/fork_projectStagesHome.ts";

// Intent (FORK-1860): each fork release's title names the project's release stage once
// the project map (FORK-1027) holds one, and none while the map is off or unreadable.

describe("the release stage a fork release names", () => {
  it("is the highest stage whose gates, and every earlier stage's, all pass", () => {
    expect(releaseStage(home(gatesAt("alpha-1")), "FORK")).toBe("Alpha 1");
    expect(releaseStage(home([...gatesAt("alpha-1"), ...gatesAt("alpha-2")]), "FORK")).toBe(
      "Alpha 2",
    );
  });

  it("is nothing while the first stage is not passed or the project is unknown, so the title stays as it was", () => {
    expect(releaseStage(home(gatesAt("alpha-1").slice(1)), "FORK")).toBeNull();
    expect(releaseStage(home(gatesAt("alpha-1")), "OTHER")).toBeNull();
  });

  it("is nothing while Project map is switched off, as the read answers no projects then", () => {
    expect(releaseStage(home(gatesAt("alpha-1"), true), "FORK")).toBeNull();
  });

  it("is read by the release scripts, and is undefined, not an error, when the home cannot be read", async () => {
    expect(await readReleaseStage({ db: home(gatesAt("alpha-1")) })).toBe("Alpha 1");
    expect(await readReleaseStage({ db: "/nonexistent/firstmate.db" })).toBeUndefined();
  });
});
