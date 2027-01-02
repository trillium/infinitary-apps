import type { AccountView } from "@shared/accounts";
import { describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type WeeklyPaceRead, WeeklyPaceService } from "../pace/fork_weeklyPaceService";
import { openDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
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

  // The plan: held work starts by itself, priority then age.
  it("starts released follow-ups by priority, then age", async () => {
    const f = held();
    for (const [id, title, priority] of [
      ["locker", "Clear the forward locker", 2],
      ["bilge", "Pump out the bilge", 1],
    ] as const) {
      f.tasks.fileFollowup({
        id,
        originId: "origin",
        title,
        goal: `${title} is done.`,
        prompt: "",
        why: "Noticed on deck.",
      });
      f.tasks.updateFields(id, { priority }, "host");
    }
    for (const id of ["lines", "locker", "bilge"]) await f.supervisor.starts.startQueuedNow(id);
    await f.sweep();
    expect(f.crewmate.promptCalls).toHaveLength(0);

    f.pace.holding = false;
    await f.sweep();
    const started = vi.mocked(f.workspace.createTaskWorktree).mock.calls.map(([id]) => id);
    expect(started).toEqual(["bilge", "lines", "locker"]);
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

describe("a home where nothing is held and Settings stays closed", () => {
  // Intent: the pacing plan's goal, "starting pacing at the first reset after install".
  it("still keeps when pacing begins, from the ready sweep", async () => {
    /** Monday, Jan 4 2027. */
    const now = Date.UTC(2027, 0, 4, 20);
    const reset = now + 3 * 86_400_000;
    const settings = new SettingsStore(openDatabase(scratchDir("pace-begins-")));
    const pace = new WeeklyPaceService({
      facts: () => ({
        accounts: [
          {
            id: "own",
            providerId: "anthropic-claude",
            label: "own",
            enabled: true,
            connected: true,
          },
        ] as AccountView[],
        quota: {
          generatedAt: new Date(now).toISOString(),
          fetchedAt: now,
          providers: [
            {
              provider: "claude",
              label: "Claude",
              accountId: "own",
              status: "ok",
              stale: false,
              windows: [
                {
                  id: "seven_day",
                  label: "weekly",
                  percentRemaining: 60,
                  resetsAtMs: reset,
                  windowSeconds: 604_800,
                },
              ],
            },
          ],
        },
        served: [],
      }),
      computers: () => [],
      mayRun: () => true,
      settings,
      now: () => now,
    });
    const world = setup(fakeCrewmate(), { pace });
    await world.supervisor.watch.sweepGates(now);
    expect(settings.paceRecord().begins).toBe(reset);
  });
});
