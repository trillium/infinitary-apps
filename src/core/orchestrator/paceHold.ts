import type { TaskRecord } from "../storage/taskRecords";
import type { TaskService } from "../tasks/taskService";
import type { CrewCore } from "./crewCore";
import { firstStartTakesGo } from "./readyGo";

/**
 * Whether weekly pace may hold this task's start at all
 * (docs/weekly-pace.md, "What waits"): a follow-up a crewmate filed, not yet
 * started, that the captain has no hand in and no asked work waits on.
 */
export function paceMayHold(tasks: TaskService, record: TaskRecord): boolean {
  if (!firstStartTakesGo(record) || record.priority === 0) return false;
  if (record.shape?.weekly_pace?.passed || record.shape?.basis) return false;
  if (!tasks.crewFilingOrigin(record.id)) return false;
  return tasks.capture.asksFor(record.id).length === 0 && !askedWorkWaitsOn(tasks, record.id);
}

/** Whether work someone other than a crewmate filed waits, directly or through others, on this one. */
function askedWorkWaitsOn(tasks: TaskService, id: string): boolean {
  const seen = new Set([id]);
  const queue = [id];
  for (let next = queue.pop(); next !== undefined; next = queue.pop())
    for (const link of tasks.graph.linksFrom(next)) {
      if (link.type !== "blocks" || seen.has(link.toId)) continue;
      seen.add(link.toId);
      const waiter = tasks.get(link.toId);
      if (!waiter || waiter.status === "done" || waiter.status === "dropped") continue;
      if (!tasks.crewFilingOrigin(waiter.id)) return true;
      queue.push(waiter.id);
    }
  return false;
}

/**
 * The one check every first start passes. A captain's start marks the task so
 * pace never holds it again, through every later wait; otherwise a task pace
 * may hold saves its wait while use runs ahead, and loses it when it may go.
 */
export function heldForPace(core: CrewCore, record: TaskRecord, captain: boolean): boolean {
  const { pace, tasks } = core.options;
  if (!pace) return false;
  if (captain) {
    if (firstStartTakesGo(record)) tasks.placement.setWeeklyPace(record.id, { passed: true });
    return false;
  }
  const held = paceMayHold(tasks, record) && pace.read().holding;
  tasks.placement.setWeeklyPace(record.id, { waiting: held });
  return held;
}
