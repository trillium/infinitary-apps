import type { TaskRecord } from "../storage/taskRecords";
import { keyOrId } from "./taskWriter";

/**
 * How a new task's reference to another is saved. Written as an id, it stays
 * that id: some readers look their task up by id alone, such as a plan part's
 * outside-event wait and a review's builder. Any other form saves as the
 * stored key or id, so a project's name written before a number never outlives
 * a rename.
 */
export function savedReference(ref: string, target: TaskRecord | undefined): string {
  if (!target) return ref;
  return ref.trim() === target.id ? target.id : keyOrId(target);
}
