import { describe, expect, it } from "vitest";
import {
  DEFAULT_LADDER,
  DEFAULT_TRACKS,
  type GateResult,
  gatesOf,
  nextStage,
  stageOf,
} from "./projectStages";

/**
 * The captain's ask (FORK-1027, "Project map"): one ladder of five stages
 * and 17 gates, and the stage is the highest one whose gates, and every
 * earlier stage's, all pass.
 */
const result = (status: GateResult["status"]): GateResult => ({
  status,
  evidence: "checked on the live site",
  commit: "a".repeat(40),
  at: 1,
});
const passing = (ids: string[]) =>
  ({ results: Object.fromEntries(ids.map((id) => [id, [result("passes")]])) }) as const;

describe("the shared ladder", () => {
  it("has five stages and 17 gates, 3/3/5/4/2 by stage", () => {
    expect(DEFAULT_LADDER.stages.map((s) => s.name)).toEqual([
      "Alpha 1",
      "Alpha 2",
      "Beta",
      "Pre-release",
      "Release",
    ]);
    const count = (stage: string) => DEFAULT_LADDER.gates.filter((g) => g.stage === stage).length;
    expect(["alpha-1", "alpha-2", "beta", "pre-release", "release"].map(count)).toEqual([
      3, 3, 5, 4, 2,
    ]);
    expect(DEFAULT_LADDER.gates).toHaveLength(17);
    expect(new Set(DEFAULT_LADDER.gates.map((g) => g.id)).size).toBe(17);
  });
});

describe("the stage a project is in", () => {
  const gates = gatesOf(DEFAULT_LADDER, undefined, { gates: [] });
  const alpha1 = ["runs-from-a-fresh-copy", "main-journey-works", "checks-run-on-every-change"];
  const alpha2 = ["saved-data-survives", "you-hear-about-trouble", "private-data-stays-private"];

  it("is none while any Alpha 1 gate lacks a pass", () => {
    expect(stageOf(gates, { results: {} })).toBeNull();
    expect(stageOf(gates, passing(alpha1.slice(0, 2)))).toBeNull();
  });

  it("is Alpha 1 once its three pass, and holds there while Alpha 2 is partly passed", () => {
    expect(stageOf(gates, passing(alpha1))).toBe("alpha-1");
    expect(stageOf(gates, passing([...alpha1, ...alpha2.slice(0, 2)]))).toBe("alpha-1");
  });

  it("counts only the latest result of a gate, so a later failure lowers the stage", () => {
    const earlier = passing([...alpha1, ...alpha2]);
    expect(stageOf(gates, earlier)).toBe("alpha-2");
    const later = {
      results: { ...earlier.results, "saved-data-survives": [result("passes"), result("fails")] },
    };
    expect(stageOf(gates, later)).toBe("alpha-1");
  });

  it("does not count partly or not checked as a pass, and skips no stage", () => {
    const partly = {
      results: { ...passing(alpha1).results, "saved-data-survives": [result("partly")] },
    };
    expect(stageOf(gates, partly)).toBe("alpha-1");
    const beta = DEFAULT_LADDER.gates.filter((g) => g.stage === "beta").map((g) => g.id);
    expect(stageOf(gates, passing([...alpha1, ...beta]))).toBe("alpha-1");
  });

  it("names the stage worked toward, never past the track's last", () => {
    expect(nextStage(null, "release")).toBe("alpha-1");
    expect(nextStage("alpha-1", "release")).toBe("alpha-2");
    expect(nextStage("alpha-1", "alpha-1")).toBeNull();
    expect(nextStage("release", "release")).toBeNull();
  });
});

describe("tracks", () => {
  const personal = DEFAULT_TRACKS.find((t) => t.id === "personal");

  it("ship production to Release and a personal tool to Works for you with Alpha 1's three gates", () => {
    expect(DEFAULT_TRACKS.map((t) => [t.id, t.last])).toEqual([
      ["production", "release"],
      ["personal", "alpha-1"],
    ]);
    expect(personal?.gates?.map((g) => g.name)).toEqual([
      "Runs from a fresh copy",
      "Main journey works",
      "Checks run on every change",
    ]);
  });

  it("gives a personal tool only its own list plus its own gates, ending at Alpha 1", () => {
    const own = {
      id: "backs-up-weekly",
      name: "Backs up weekly",
      how: "A backup file is newer than a week.",
      stage: "alpha-1" as const,
    };
    const late = { ...own, id: "late", stage: "beta" as const };
    const gates = gatesOf(DEFAULT_LADDER, personal, { gates: [own, late] });
    expect(gates.map((g) => g.id)).toEqual([
      "personal-runs-from-a-fresh-copy",
      "personal-main-journey-works",
      "personal-checks-run-on-every-change",
      "backs-up-weekly",
    ]);
    expect(stageOf(gates, passing(gates.map((g) => g.id)))).toBe("alpha-1");
  });
});
