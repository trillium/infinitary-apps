import { describe, expect, it } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import type { WeeklyPaceRead } from "../pace/weeklyPaceService";
import { seedTask } from "../tasks/seedTask";

fakeCrewTimersEachTest();

/**
 * Intent: the approved pacing plan's card: "The first mate's start_now does
 * not pass the hold unless it carries the captain's words", "you press Start
 * on it, and it starts right away", and held follow-ups "start by themselves",
 * through the real supervisor.
 */
function held() {
  const pace = { holding: true };
  const crewmate = fakeCrewmate();
  const world = setup(crewmate, { pace: { read: () => pace as unknown as WeeklyPaceRead } });
  seedTask(world.tasks, { id: "origin", title: "Fix the harbour map export", status: "idle" });
  world.tasks.fileFollowup({
    id: "lines",
    originId: "origin",
    title: "Coil the mooring lines",
    goal: "The mooring lines are coiled and stowed.",
    prompt: "",
    why: "They were left wet on deck.",
  });
  const sweep = async () => {
    await world.supervisor.watch.sweepGates(Date.now());
    await tick();
  };
  return { ...world, crewmate, pace, sweep };
}

describe("a start while use is ahead of pace", () => {
  it("queues the first mate's own start, then starts it once pace lets it", async () => {
    const f = held();
    const answer = await f.supervisor.starts.startQueuedNow("lines");
    await f.sweep();
    expect(answer).toContain("Claude use is ahead of pace");
    expect(f.tasks.get("lines")).toMatchObject({ status: "open", startPolicy: "when-ready" });
    expect(f.tasks.get("lines")?.shape?.weekly_pace?.since).toEqual(expect.any(Number));
    expect(f.crewmate.promptCalls).toHaveLength(0);

    f.pace.holding = false;
    await f.sweep();
    expect(f.tasks.get("lines")?.status).toBe("active");
    expect(f.crewmate.promptCalls).toHaveLength(1);
  });

  it("starts at once on the captain's Start", async () => {
    const f = held();
    await f.supervisor.starts.startQueuedNow("lines", { audience: "captain", direct: true });
    await tick();
    expect(f.tasks.get("lines")?.status).toBe("active");
  });

  it("starts at once when the first mate's start carries the captain's words", async () => {
    const f = held();
    await f.supervisor.starts.startQueuedNow("lines", { captainAsked: true });
    await tick();
    expect(f.tasks.get("lines")?.status).toBe("active");
  });
});
