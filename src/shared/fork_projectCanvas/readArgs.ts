import { z } from "zod";

/**
 * What the read catalog's `projects.map` entry (../reads.ts) runs, apart from
 * the canvas's own schemas (./schema.ts): the phone's card and panel hosts
 * bundle the catalog, and carry only card code (scripts/phone-card-modules.ts).
 */

/** How many stacks one read may ask to see opened. */
const OPEN_STACKS = 40;

export const projectCanvasArgsSchema = z.strictObject({
  /** Only whether Project map is on: nothing is laid out or drawn. What shows the task board's Map tab. */
  probe: z.literal(true).optional(),
  /** One project's canvas, by its id; every project's when left out. */
  project: z.string().min(1).max(64).optional(),
  /** Whether finished work is stacked; stacked when left out. */
  finished: z.enum(["stacked", "shown"]).optional(),
  /** The stacks opened in place, by id, while finished work is stacked. */
  open: z.array(z.string().min(1).max(160)).max(OPEN_STACKS).optional(),
  /**
   * A reader's ask to measure this project's results against the main line
   * again now: a number that grows with each ask, so a re-read of the same
   * subscription asks nothing new.
   */
  again: z.number().int().nonnegative().optional(),
});
export type ProjectCanvasArgs = z.infer<typeof projectCanvasArgsSchema>;

/** A task's box on the canvas, by the task's id: ids keep to the letters a diagram's ids may hold. */
export function taskBoxId(taskId: string): string {
  return `t-${taskId.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}
