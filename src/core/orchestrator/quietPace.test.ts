import { describe, expect, it } from "vitest";
import type { RecordedRun } from "../storage/scheduleStore";
import {
  foundQuiet,
  PACE_CEILING_MINUTES,
  PACE_FLOOR_MINUTES,
  PACE_RUNS_READ,
  pacedMinutes,
  QUIET_RUNS_PER_STEP,
  quietStreak,
} from "./quietPace";

type Run = Pick<RecordedRun, "delivery" | "found">;

const quiet: Run = {
  delivery: "handled",
  found: "Checked the open rows.\nFound: quiet - nothing needed you",
};
const news: Run = { delivery: "handled", found: "Found: news - the release went out" };

describe("a paced rule's bounds", () => {
  it("holds the captain's floor and ceiling", () => {
    expect(PACE_FLOOR_MINUTES).toBe(15);
    expect(PACE_CEILING_MINUTES).toBe(240);
    expect(QUIET_RUNS_PER_STEP).toBe(3);
  });

  it("never leaves the bounds, whatever the streak", () => {
    for (let streak = -3; streak <= 1_000; streak += 1) {
      const minutes = pacedMinutes(streak);
      expect(minutes).toBeGreaterThanOrEqual(PACE_FLOOR_MINUTES);
      expect(minutes).toBeLessThanOrEqual(PACE_CEILING_MINUTES);
    }
    expect(pacedMinutes(Number.MAX_SAFE_INTEGER)).toBe(PACE_CEILING_MINUTES);
  });

  it("reads just enough runs to reach the ceiling", () => {
    expect(pacedMinutes(PACE_RUNS_READ)).toBe(PACE_CEILING_MINUTES);
    expect(pacedMinutes(PACE_RUNS_READ - 1)).toBeLessThan(PACE_CEILING_MINUTES);
  });
});

describe("slowing after quiet runs", () => {
  it("stays at the floor until the third quiet run in a row, then doubles every three", () => {
    expect([0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 30].map(pacedMinutes)).toEqual([
      15, 15, 15, 30, 30, 60, 60, 120, 120, 240, 240,
    ]);
  });

  it("counts quiet runs from the newest back to the first that was not quiet", () => {
    expect(quietStreak([quiet, quiet, quiet, news, quiet])).toBe(3);
    expect(quietStreak([news, quiet, quiet, quiet])).toBe(0);
    expect(quietStreak([])).toBe(0);
  });

  it("skips a run still waiting, and ends the streak on one taken back", () => {
    expect(quietStreak([{ delivery: "waiting" }, quiet, quiet])).toBe(2);
    expect(quietStreak([quiet, { delivery: "cancelled" }, quiet])).toBe(1);
  });
});

describe("what counts as quiet", () => {
  it("is only a Found line whose first word is quiet", () => {
    expect(foundQuiet("Found: quiet - nothing needed you")).toBe(true);
    expect(foundQuiet("found:QUIET")).toBe(true);
    expect(foundQuiet("Found: quietly moved a row")).toBe(false);
    expect(foundQuiet("Found: news - a card changed")).toBe(false);
    expect(foundQuiet("Found: fault - history unreadable")).toBe(false);
    expect(foundQuiet("All quiet.")).toBe(false);
    expect(foundQuiet("")).toBe(false);
    expect(foundQuiet(undefined)).toBe(false);
  });

  it("reads the last Found line when the turn wrote more than one", () => {
    expect(foundQuiet("Found: quiet - draft\nThen a reply arrived.\nFound: news - a reply")).toBe(
      false,
    );
    expect(foundQuiet("Found: news - earlier\nFound: quiet - handled already")).toBe(true);
  });
});
