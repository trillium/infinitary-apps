/**
 * A show_merge_card call that stopped on running checks is finished by the app
 * when they pass at the same version, story and words; a failed check, a new
 * commit, a changed story or a new message cancels it and the crewmate is woken
 * as before. With autonomy on the card merges the change, so a card appears only
 * from a recorded call of the task's own crewmate (the captain's intent for the
 * finish-declared-requests part). Real task record, inbox and check watch over a
 * scripted read, walk and card write.
 */
import type { MergeCardRequest } from "@shared/changePresentation";
import { describe, expect, it } from "vitest";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import { openInMemoryDatabase } from "../storage/db";
import { InboxStore } from "../storage/inboxStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { armWatch, CheckWatcher, type WatchedReading } from "./checkWatch";
import type { MergeCardWalk } from "./mergeCardSteps";
import { cancelOnMessage, dropStanding, finishStanding, keepStanding } from "./standingMergeCard";
import type { TypedWake } from "./wakes";

const HEAD = "5ca2d466ee21f9733827383f23df81f3874e0d10";
const NEWER = "732a709e5b1c48d2a9f03e6c7d1b84a2f5e90c13";
const REQUEST: MergeCardRequest = {
  id: "merge-meter",
  after: "close",
  asksFirst: "Say before merging",
};

function setup() {
  const now = 1_000_000;
  const db = openInMemoryDatabase();
  const tasks = new TaskService({ db, strict: true, now: () => now });
  const inbox = new InboxStore(db, { now: () => now });
  seedTask(tasks, { id: "t1", title: "Share the meter fix", status: "completed", branch: "fm/t1" });
  seedTask(tasks, { id: "t2", title: "Another task", status: "completed", branch: "fm/t2" });
  inbox.onEnqueue((row) => cancelOnMessage(tasks, row));
  const steers: TypedWake[] = [];
  const shown: { taskId: string; request: MergeCardRequest }[] = [];
  let walk: MergeCardWalk = {
    did: [],
    ready: { revision: 2, title: "The meter reads true", head: HEAD },
  };
  let during = () => {};
  const deps = {
    tasks,
    show: async (taskId: string, accept: (walk: MergeCardWalk) => MergeCardRequest | undefined) => {
      during();
      const request = accept(structuredClone(walk));
      if (!request) return false;
      shown.push({ taskId, request });
      return true;
    },
  };
  const watcher = new CheckWatcher({
    tasks,
    inbox,
    read: async () => reading,
    steer: async (_taskId, wake) => {
      steers.push(wake);
    },
    standing: {
      finish: (taskId) => finishStanding(deps, taskId),
      drop: (taskId) => dropStanding(tasks, taskId),
    },
  });
  let reading: WatchedReading = finished("success");
  function finished(state: "success" | "failure"): WatchedReading {
    return {
      kind: "finished",
      head: HEAD,
      change: "PR #7",
      checks: [{ name: "linux-checks", state }],
    };
  }
  const keep = (taskId = "t1", head = HEAD, revision = 2, request = REQUEST) => {
    seedDelivery(tasks, taskId, { ciWatch: armWatch(undefined, HEAD, now), prNumber: 7 });
    keepStanding(tasks, taskId, { head, revision, title: "The meter reads true" }, request, now);
  };
  return {
    tasks,
    inbox,
    steers,
    shown,
    keep,
    standing: (taskId = "t1") => tasks.get(taskId)?.delivery?.standingMerge,
    settle: async (state: "success" | "failure" = "success") => {
      reading = finished(state);
      await watcher.poll(now + 5 * 60_000);
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    duringWalk: (change: () => void) => {
      during = change;
    },
    moveStory: (next: MergeCardWalk) => {
      walk = next;
    },
  };
}

describe("a standing show_merge_card call", () => {
  it("shows the recorded card itself when the checks pass at the same version and story, waking nobody", async () => {
    const at = setup();
    at.keep();
    await at.settle();
    expect(at.shown).toEqual([{ taskId: "t1", request: REQUEST }]);
    expect(at.steers).toHaveLength(0);
  });

  it("wakes the crewmate and shows nothing when a check failed", async () => {
    const at = setup();
    at.keep();
    await at.settle("failure");
    expect(at.shown).toHaveLength(0);
    expect(at.steers).toHaveLength(1);
    expect(at.standing()).toBeUndefined();
  });

  it("wakes the crewmate and shows nothing after a new commit", async () => {
    const at = setup();
    at.keep();
    at.moveStory({ did: [], ready: { revision: 2, title: "The meter reads true", head: NEWER } });
    await at.settle();
    expect(at.shown).toHaveLength(0);
    expect(at.steers).toHaveLength(1);
    expect(at.standing()).toBeUndefined();
  });

  it("wakes the crewmate and shows nothing after the story changed", async () => {
    const at = setup();
    at.keep();
    at.moveStory({ did: [], ready: { revision: 3, title: "The meter reads true", head: HEAD } });
    await at.settle();
    expect(at.shown).toHaveLength(0);
    expect(at.steers).toHaveLength(1);
  });

  it("wakes the crewmate and shows nothing after a new message for the task", async () => {
    const at = setup();
    at.keep();
    at.inbox.enqueue("t1", "The captain asks you to wait.");
    expect(at.standing()).toBeUndefined();
    await at.settle();
    expect(at.shown).toHaveLength(0);
    expect(at.steers).toHaveLength(1);
  });

  it("drops the call at the host's own checks notice, so a green rerun at the same head shows no card", async () => {
    const at = setup();
    at.keep();
    at.inbox.enqueue("t1", {
      facts: { kind: "checks-settled", outcome: "failed", checks: [] },
    } as TypedWake);
    expect(at.standing()).toBeUndefined();
    await at.settle();
    expect(at.shown).toHaveLength(0);
  });

  it("shows no card and drops the call when the task went back to the backlog", async () => {
    const at = setup();
    at.keep();
    at.tasks.starts.setQueued("t1", "unqueue-task", { actor: "captain" });
    await at.settle();
    expect(at.shown).toHaveLength(0);
    expect(at.standing()).toBeUndefined();
    expect(at.steers).toHaveLength(1);
  });

  it("shows no card when the task went back to the backlog while the walk read the forge", async () => {
    const at = setup();
    at.keep();
    at.duringWalk(() => at.tasks.starts.setQueued("t1", "unqueue-task", { actor: "captain" }));
    await at.settle();
    expect(at.shown).toHaveLength(0);
    expect(at.standing()).toBeUndefined();
  });

  it("leaves another task's standing call alone when a message arrives for this one", () => {
    const at = setup();
    at.keep("t2");
    at.inbox.enqueue("t1", "Hello");
    expect(at.standing("t2")).toBeDefined();
  });

  // The merge follows the card where autonomy is on: no recorded call, no card.
  it("shows no card for passing checks when the crewmate made no call", async () => {
    const at = setup();
    seedDelivery(at.tasks, "t1", { ciWatch: armWatch(undefined, HEAD, 1_000_000), prNumber: 7 });
    await at.settle();
    expect(at.shown).toHaveLength(0);
    expect(at.steers).toHaveLength(1);
  });

  it("shows the card of the task whose own call is recorded, and wakes the one with none", async () => {
    const at = setup();
    at.keep("t2");
    seedDelivery(at.tasks, "t1", { ciWatch: armWatch(undefined, HEAD, 1_000_000), prNumber: 7 });
    await at.settle();
    expect(at.shown.map((card) => card.taskId)).toEqual(["t2"]);
    expect(at.steers).toHaveLength(1);
  });
});
