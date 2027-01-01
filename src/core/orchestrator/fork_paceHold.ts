import type { TaskRecord } from "../storage/taskRecords";
import { liveGate } from "../tasks/taskHolds";
import type { TaskService } from "../tasks/taskService";
import type { CrewCore } from "./crewCore";
import { firstStartTakesGo } from "./readyGo";

/**
 * Whether weekly pace may hold this task's start at all
 * (docs/fork_weekly-pace.md, "What waits"): a follow-up a crewmate filed, not yet
 * started, that the captain has no hand in and no asked work waits on.
 */
export function paceMayHold(tasks: TaskService, record: TaskRecord): boolean {
  return (
    firstStartTakesGo(record) && !askedFor(tasks, record) && !askedWorkWaitsOn(tasks, record.id)
  );
}

/** Whether a task is more than a crewmate's own follow-up: the captain's, or Urgent. */
function askedFor(tasks: TaskService, record: TaskRecord): boolean {
  return (
    !tasks.crewFilingOrigin(record.id) ||
    record.priority === 0 ||
    record.shape?.weekly_pace?.passed === true ||
    record.shape?.basis !== undefined ||
    tasks.capture.asksFor(record.id).length > 0
  );
}

/**
 * Whether open asked work waits on this task, directly or through others: it
 * is blocked by it, or has it as a part.
 */
function askedWorkWaitsOn(tasks: TaskService, id: string): boolean {
  const seen = new Set([id]);
  const queue = [id];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    const blocked = tasks.graph.linksFrom(next).filter((link) => link.type === "blocks");
    for (const waiterId of [...blocked.map((link) => link.toId), tasks.get(next)?.parentId]) {
      if (!waiterId || seen.has(waiterId)) continue;
      seen.add(waiterId);
      const waiter = tasks.get(waiterId);
      if (!waiter || waiter.status === "done" || waiter.status === "dropped") continue;
      if (askedFor(tasks, waiter)) return true;
      queue.push(waiter.id);
    }
  }
  return false;
}

/** How many tasks wait for pace now; a saved wait outlives a task's place in the ready query. */
export function paceWaiting(tasks: TaskService): number {
  return tasks.graph.listReady().filter((task) => task.shape?.weekly_pace?.since !== undefined)
    .length;
}

/**
 * The one check every first start passes. A captain's start marks a follow-up
 * so pace never holds it again, through every later wait; otherwise a task
 * pace may hold saves its wait while use runs ahead, and loses it when it may
 * go. A held task spends the gate that opened and starts when ready, so its
 * wait line names pace and the ready sweep starts it (docs/task-graph.md,
 * "A queued task's go").
 */
export function heldForPace(core: CrewCore, record: TaskRecord, captain: boolean): boolean {
  const { pace, tasks } = core.options;
  if (!pace) return false;
  if (captain) {
    if (firstStartTakesGo(record) && tasks.crewFilingOrigin(record.id))
      tasks.placement.setWeeklyPace(record.id, { passed: true });
    return false;
  }
  const held = paceMayHold(tasks, record) && pace.read().holding;
  tasks.placement.setWeeklyPace(record.id, { waiting: held });
  if (held) {
    if (liveGate(record)) tasks.placement.setGate(record.id, null);
    if (record.startPolicy !== "when-ready")
      tasks.updateFields(record.id, { startPolicy: "when-ready" }, "host");
  }
  return held;
}
