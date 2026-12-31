import { openInMemoryDatabase } from "@core/storage/db";
import type { CrewStop } from "@shared/tasks";
import { describe, expect, it } from "vitest";
import { EVERYWHERE_SCOPE } from "../knowledge/access";
import { KnowledgeService } from "../knowledge/knowledgeService";
import type { TaskRecord } from "../storage/taskRecordTypes";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { HeldForRetiredDirection } from "./fork_heldForRetiredDirection";
import type { TypedWake } from "./wakes";

/**
 * Intent: the captain's ask of Dec 29, 2026 ("We get the info, we use the
 * info to identify gaps, we evaluate those gaps to close"), on the gap the
 * test-failure sweep found: FORK-1801, PAA-4, DOTF-433 and TRIL-6 stopped
 * for the hard-stop direction and stayed in the backlog two days after the
 * captain retired it. When a direction is retired, the first mate wakes
 * every task whose crew stop, or its own park, says it is held for it.
 */

const HARBOR = { id: "repo-harbor", name: "harbor", path: "/projects/harbor" };
const HARD_STOP = {
  id: "hard-stop",
  text: "Hard stop: start, resume, steer or merge no work and run no automations until the captain says to resume.",
};
/** A direction whose id starts the same way, which the hard stop's id must not name. */
const HARD_STOP_FORK = {
  id: "hard-stop-fork",
  text: "Hold the fork's release until the next rebuild is ready.",
};
/** The stop DOTF-433's crewmate wrote on Dec 26, with the hard stop's id. */
const HELD: CrewStop = {
  by: "crewmate",
  why: "Standing direction d:hard-stop, the captain's words: Hard stop all work including all automations until further notice.",
  until: "The captain says to resume work.",
  owner: "captain",
};

function fixture() {
  const tasks = new TaskService({ db: openInMemoryDatabase(), strict: true });
  const knowledge = new KnowledgeService({
    projects: { get: (id) => (id === HARBOR.id ? HARBOR : undefined), list: () => [HARBOR] },
  });
  for (const direction of [HARD_STOP, HARD_STOP_FORK])
    knowledge.directions.change({
      op: "add",
      ...direction,
      scope: EVERYWHERE_SCOPE,
      reason: "The captain asked for it.",
    });
  // The first mate's inbox keeps one wake per once-name, as `enqueueWake` does.
  const wakes: TypedWake[] = [];
  const switchOn = { on: true };
  const watcher = () =>
    new HeldForRetiredDirection({
      directions: knowledge.directions,
      tasks,
      notify: (wake) => {
        if (!wakes.some((kept) => kept.once === wake.once)) wakes.push(wake);
      },
      on: () => switchOn.on,
    });
  /** A started task the first mate parked with this reason, as `update_task` on-request does. */
  const parked = (id: string, title: string, reason: string): TaskRecord => {
    seedTask(tasks, { id, title, repoId: HARBOR.id, status: "idle", sessionFile: `${id}.jsonl` });
    const moved = tasks.starts.setQueued(id, "unqueue-task", { actor: "firstmate", reason });
    if (!moved.ok) throw new Error(moved.text);
    return tasks.get(id) as TaskRecord;
  };
  /** A started task its crew moved to the backlog with this stop, as a report's stop does. */
  const stopped = (id: string, title: string, stop: CrewStop): TaskRecord => {
    seedTask(tasks, { id, title, repoId: HARBOR.id, status: "idle", sessionFile: `${id}.jsonl` });
    const moved = tasks.starts.setQueued(id, "unqueue-task", {
      actor: "crewmate",
      reason: stop.why,
      stop,
    });
    if (!moved.ok) throw new Error(moved.text);
    return tasks.get(id) as TaskRecord;
  };
  const retire = (id: string, expectedRevision = 1) =>
    knowledge.directions.change({
      op: "retire",
      id,
      expectedRevision,
      reason: "The captain said to resume.",
    });
  return { tasks, knowledge, wakes, switchOn, watcher, stopped, parked, retire };
}

describe("work held for a retired direction", () => {
  it("wakes the first mate once about a task its crewmate stopped for the hard stop, past the captain stop recorded after it", async () => {
    const { tasks, knowledge, wakes, watcher, stopped, retire } = fixture();
    const held = stopped("serve-agentic", "Serve agentic on the runner pool", HELD);
    expect(tasks.starts.declareCaptainStop(held.id, "firstmate")).toEqual({
      ok: true,
      changed: true,
    });
    const watching = watcher();
    watching.watch(knowledge);
    watching.settle();
    expect(wakes).toEqual([]);

    retire(HARD_STOP.id);
    await Promise.resolve();

    expect(wakes).toEqual([
      {
        facts: {
          kind: "held-for-retired-direction",
          task: { id: held.id, key: held.key, title: "Serve agentic on the runner pool" },
          direction: { id: "d:hard-stop", revision: 2, text: HARD_STOP.text },
          hold: { by: "crew", stop: HELD },
          captainStop: true,
        },
        once: `held-for-retired-direction:serve-agentic:${held.backlogSince}:hard-stop:2`,
      },
    ]);

    // Another knowledge write, and the pass at the next start, tell nothing new.
    knowledge.directions.change({
      op: "add",
      text: "Keep cards short.",
      scope: EVERYWHERE_SCOPE,
      reason: "The captain asked for it.",
    });
    await Promise.resolve();
    watcher().settle();
    expect(wakes).toHaveLength(1);
  });

  it("names only the tasks whose stop writes the retired direction's whole id", async () => {
    const { tasks, knowledge, wakes, watcher, stopped, retire } = fixture();
    const held = stopped("hats-journey", "Hats journey fails on main", HELD);
    stopped("fork-release", "Cut the fork's next release", {
      by: "crewmate",
      why: "Standing direction d:hard-stop-fork holds the fork's release.",
      until: "The next rebuild is ready.",
      owner: "captain",
    });
    stopped("pool-check", "Check the pool's health", {
      by: "crewmate",
      why: "AGENTS.md says to ask before deleting a runner.",
      until: "The captain answers the runner card.",
      owner: "captain",
    });
    // An unstarted task the first mate holds on the captain's word has no crew stop.
    seedTask(tasks, {
      id: "later-idea",
      title: "Later idea",
      repoId: HARBOR.id,
      status: "queued",
      startPolicy: "on-request",
    });
    expect(tasks.starts.declareCaptainStop("later-idea", "firstmate").ok).toBe(true);
    watcher().watch(knowledge);

    retire(HARD_STOP.id);
    await Promise.resolve();

    expect(wakes.map((wake) => wake.facts)).toEqual([
      expect.objectContaining({
        kind: "held-for-retired-direction",
        task: expect.objectContaining({ id: held.id }),
        captainStop: false,
      }),
    ]);
  });

  it("wakes the first mate about a task it parked itself naming the hard stop's id, and not one it parked for something else", async () => {
    const { tasks, knowledge, wakes, watcher, parked, retire } = fixture();
    // ROT-119's park reason of Dec 27, and SCR-2665's earlier one, which names no direction.
    const reason =
      "Held under the captain's hard stop (d:hard-stop); on resume, run its read-only voice check on m1studio1.";
    const held = parked("voice-check", "Run the voice check", reason);
    expect(tasks.starts.declareCaptainStop(held.id, "firstmate").ok).toBe(true);
    parked(
      "mewtwo-restart",
      "Restart mewtwo's sessions",
      "Idle 36 minutes after the mewtwo restart with nothing running; parked until it is next needed.",
    );
    watcher().watch(knowledge);

    retire(HARD_STOP.id);
    await Promise.resolve();

    expect(wakes).toEqual([
      {
        facts: {
          kind: "held-for-retired-direction",
          task: { id: held.id, key: held.key, title: "Run the voice check" },
          direction: { id: "d:hard-stop", revision: 2, text: HARD_STOP.text },
          hold: { by: "firstmate", reason },
          captainStop: true,
        },
        once: `held-for-retired-direction:voice-check:${held.backlogSince}:hard-stop:2`,
      },
    ]);
  });

  it("wakes nobody when a direction is revised and still stands", async () => {
    const { knowledge, wakes, watcher, stopped } = fixture();
    stopped("serve-agentic", "Serve agentic on the runner pool", HELD);
    watcher().watch(knowledge);

    knowledge.directions.change({
      op: "revise",
      id: HARD_STOP.id,
      expectedRevision: 1,
      text: "Hard stop on merges only, until the captain says to resume.",
      reason: "The captain narrowed it.",
    });
    await Promise.resolve();

    expect(wakes).toEqual([]);
  });

  it("hears at the next start a retirement made while nothing watched", () => {
    const { wakes, watcher, stopped, retire } = fixture();
    const held = stopped("serve-agentic", "Serve agentic on the runner pool", HELD);
    retire(HARD_STOP.id);
    expect(wakes).toEqual([]);

    watcher().settle();

    expect(wakes.map((wake) => wake.once)).toEqual([
      `held-for-retired-direction:serve-agentic:${held.backlogSince}:hard-stop:2`,
    ]);
  });

  it("reads a review's stop of the change it reads the same way", async () => {
    const { knowledge, wakes, watcher, stopped, retire } = fixture();
    const review: CrewStop = {
      by: "review",
      review: "FORK-2060",
      why: "Standing direction d:hard-stop says to merge no work.",
      until: "The captain says to resume.",
    };
    const held = stopped("serve-agentic", "Serve agentic on the runner pool", review);
    watcher().watch(knowledge);

    retire(HARD_STOP.id);
    await Promise.resolve();

    expect(wakes.map((wake) => wake.facts)).toEqual([
      expect.objectContaining({
        task: expect.objectContaining({ id: held.id }),
        hold: { by: "crew", stop: review },
      }),
    ]);
  });

  it("sends nothing while its switch is off, and hears the retirement once it is on again", async () => {
    const { knowledge, wakes, switchOn, watcher, stopped, retire } = fixture();
    const held = stopped("serve-agentic", "Serve agentic on the runner pool", HELD);
    switchOn.on = false;
    const watching = watcher();
    watching.watch(knowledge);

    retire(HARD_STOP.id);
    await Promise.resolve();
    expect(wakes).toEqual([]);

    switchOn.on = true;
    watching.settle();
    expect(wakes.map((wake) => wake.once)).toEqual([
      `held-for-retired-direction:serve-agentic:${held.backlogSince}:hard-stop:2`,
    ]);
  });

  it("tells nothing about a task started again before the retirement", async () => {
    const { tasks, knowledge, wakes, watcher, stopped, retire } = fixture();
    const held = stopped("serve-agentic", "Serve agentic on the runner pool", HELD);
    expect(tasks.starts.leaveBacklog(held.id, { actor: "captain" })).toBeTruthy();
    watcher().watch(knowledge);

    retire(HARD_STOP.id);
    await Promise.resolve();

    expect(wakes).toEqual([]);
  });
});
