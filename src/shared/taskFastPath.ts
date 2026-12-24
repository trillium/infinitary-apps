/**
 * The captain's fast path (docs/task-graph.md, "Priority"): a press that puts a
 * task at Urgent (priority 0), which every computer's heavy-run line already
 * starts first (docs/heavy-runs.md). It is a fact on the task's own record,
 * written by `TaskService.setFastPath`; these are its words, read by the
 * record's head, the Tasks rows and the board tile menu, and by its timeline.
 */

import * as m from "./i18n/messages.generated.ts";

/** The Urgent priority, which the line starts first. */
export const FAST_PATH_PRIORITY = 0;
/** The priority a task returns to when no press recorded the one it had. */
export const FAST_PATH_NORMAL_PRIORITY = 2;

/** Fast path and Leave fast path in the process's language. */
export const FAST_PATH_WORDS = {
  get on() {
    return m.taskFastPathOn();
  },
  get off() {
    return m.taskFastPathOff();
  },
};

/** What a press says to a screen reader: its words, then the task's key. */
export function fastPathActionLabel(onFastPath: boolean, key: string): string {
  return `${onFastPath ? FAST_PATH_WORDS.off : FAST_PATH_WORDS.on} ${key}`.trim();
}

/** The record's Activity line for a press: the priority it wrote, and for a leave the one it restored. */
export function fastPathActivity(on: boolean, priority: number): string {
  // i18n-exempt: a timeline line written into the task's record in English, like the pin's.
  return on
    ? "You put this task on the fast path: its waiting heavy runs go first in each computer's line."
    : `You took this task off the fast path: its priority is ${priority} again.`;
}

export function fastPathMissingRefusal(id: string): string {
  // i18n-exempt: a refusal read by the first mate's model, never shown as is.
  return `Cannot change the fast path of ${id}: that task is not here.`;
}

export function fastPathClosedRefusal(id: string): string {
  // i18n-exempt: a refusal read by the first mate's model, never shown as is.
  return `Cannot change the fast path of ${id}: that task is not open or active.`;
}
