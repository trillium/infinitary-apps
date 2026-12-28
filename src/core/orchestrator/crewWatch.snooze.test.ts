import { describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { seedTask } from "../tasks/seedTask";

// FORK-440: a snoozed card "comes back when due". Release runs on the supervisor's
// one-minute tick, which is how a card snoozed for an hour returns while the app runs.

fakeCrewTimersEachTest();

describe("a snoozed card on the supervisor's tick", () => {
  it("stays aside before its time and returns on top once the tick passes it", async () => {
    const at = setup(fakeCrewmate());
    const { cards } = at.supervisor;
    const decision = {
      title: "Which way?",
      body: "<p>Two ways to go.</p>",
      actions: [
        { id: "left", label: "Left" },
        { id: "right", label: "Right", default: true },
      ],
    };
    const note = (task: string, id: string) => {
      seedTask(at.tasks, { id: task, title: `Task ${task}`, status: "idle" });
      const made = cards.emitCrewmateCard(task, { ...decision, id }, "m");
      cards.closeOut({ kind: "crewmate", taskId: task }, "report");
      cards.flushBroadcast();
      return made;
    };
    const a = note("one", "pick-a");
    note("two", "pick-b");
    await tick();

    const result = cards.snooze(a, { choice: "hour", zone: "America/Los_Angeles" });
    expect("until" in result).toBe(true);
    await tick();
    expect(at.cards().find((card) => card.id === a)).toMatchObject({ minimized: true });

    await vi.advanceTimersByTimeAsync(30 * 60_000);
    await at.supervisor.watch.pollCheckWatches(Date.now());
    expect(at.cards().find((card) => card.id === a)?.minimized).toBe(true);

    await vi.advanceTimersByTimeAsync(31 * 60_000);
    await at.supervisor.watch.pollCheckWatches(Date.now());
    await tick();
    const back = at.cards().find((card) => card.id === a);
    expect(back?.minimized).toBeFalsy();
    expect(back?.snoozedUntil).toBeUndefined();
    const other = at.cards().find((card) => card.id !== a);
    expect(back?.priority).toBeGreaterThan(other?.priority ?? 0);
  });
});
