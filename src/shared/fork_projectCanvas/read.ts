import type { TaskBoardDelta } from "../tasks";
import { taskBoxId } from "./readArgs";
import type { ProjectCanvas } from "./schema";

/**
 * How the `projects.map` read (src/shared/reads.ts) keeps an open canvas
 * current without drawing it again for nothing.
 */

/**
 * Whether a change to the task board may move the canvas a reader holds.
 * Every project's canvas counts each project's open work, so any change may;
 * one project's draws only the tasks linked to it, and a new link says so
 * itself (`project_map_changed`). A reader with nothing held yet is read on
 * its own, so a board change adds no read for it.
 */
export function canvasMovedByTasks(delta: TaskBoardDelta, held: unknown): boolean {
  const canvas = held as ProjectCanvas | undefined;
  if (!canvas?.on) return false;
  if (canvas.level === "all") return true;
  const drawn = new Set([
    ...canvas.boxes.map((box) => box.id),
    ...canvas.inner.map((inner) => inner.box),
  ]);
  return [...delta.upserts.map((task) => task.id), ...delta.removed].some((id) =>
    drawn.has(taskBoxId(id)),
  );
}

/** Whether two answers draw the same canvas: `at` is the home's clock, which moves with every read. */
export function sameCanvas(current: unknown, next: unknown): boolean {
  if (!current || !next || typeof current !== "object" || typeof next !== "object") return false;
  return (
    JSON.stringify({ ...(current as ProjectCanvas), at: 0 }) ===
    JSON.stringify({ ...(next as ProjectCanvas), at: 0 })
  );
}
