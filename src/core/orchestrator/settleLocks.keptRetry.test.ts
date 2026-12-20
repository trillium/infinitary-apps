import { describe, expect, it } from "vitest";
import {
  HEAD,
  PR,
  settleWorld,
  standingApproval,
  TASK,
} from "../../../tests/helpers/settleHarness";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";

/**
 * A kept merge approval that gives up because the crewmate is mid-turn runs
 * after the merge that waited for that turn, and the two never run at once.
 * Acceptance of the merge-lock step: the five-step sequence.
 */
describe("a kept approval that gave up mid-turn", () => {
  it("runs after the merge that waited for the turn, and never beside it", async () => {
    const world = settleWorld();
    seedDelivery(world.tasks, TASK, { mergeAuthorization: standingApproval() });
    const order: string[] = [];
    let held = 0;
    let maxHeld = 0;
    const enter = (label: string): void => {
      held += 1;
      maxHeld = Math.max(maxHeld, held);
      order.push(label);
    };
    const leave = (): void => {
      held -= 1;
    };
    world.merge = async () => {
      enter("X");
      leave();
      return { ok: true, text: `Merged #${PR} on GitHub.`, receipt: { head: HEAD } };
    };

    // 1. The crewmate is mid-turn. 2. X's kept approval sees that and gives up.
    world.live.runtime = "streaming";
    await world.kept.runMergeAuthorization(TASK);
    await new Promise((resolve) => setImmediate(resolve));
    expect(order).toEqual([]);
    expect(world.log.some((line) => line.startsWith("merge:"))).toBe(false);

    // 3. Y's merge waits for the turn to end, holding the task's one settle.
    const y = world.locks.claim(TASK, "merge-pr");
    const waiting = y.waitForTurnEnd({
      mode: "merge-pr",
      actor: "captain",
      requestedAt: 1,
      proceedWithOpen: false,
    });
    expect(world.locks.holder(TASK)).toBe("merge-pr");

    // 4. The turn ends. Y merges while it still holds the lock.
    world.live.runtime = "idle";
    expect(world.locks.turnEnded(TASK)).toBe(true);
    await waiting;
    enter("Y");
    await new Promise((resolve) => setImmediate(resolve));
    expect(order).toEqual(["Y"]);
    expect(held).toBe(1);
    leave();
    // The click clears the wait before it releases the settle.
    world.tasks.delivery.setPendingSettle(TASK, null);
    y.release();

    // 5. X's kept approval runs after Y finishes, and the two never overlapped.
    await new Promise((resolve) => setImmediate(resolve));
    expect(order).toEqual(["Y", "X"]);
    expect(maxHeld).toBe(1);
  });
});
