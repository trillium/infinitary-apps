import { z } from "zod";
import { stageIdSchema } from "../projectStages";

/**
 * The project canvas as the home answers it (docs/project-stages.md, "The
 * canvas"): one level laid out and drawn, with what a page needs to choose,
 * find, step and open on it. The home lays it out and draws it, so every
 * reader shows the same drawing and none carries the layout code.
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

const rectShape = {
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
};

/** A task's box on the canvas, by the task's id: ids keep to the letters a diagram's ids may hold. */
export function taskBoxId(taskId: string): string {
  return `t-${taskId.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}

export const CANVAS_BOX_KINDS = [
  "stage",
  "project",
  "goal",
  "now",
  "gate",
  "task",
  "other",
] as const;

export const canvasBoxSchema = z.strictObject({
  id: z.string(),
  kind: z.enum(CANVAS_BOX_KINDS),
  ...rectShape,
  /** The stage whose column or frame holds it; null for a box in none. */
  stage: stageIdSchema.nullable(),
  /** On a project's box and its goal's: the project Enter opens. */
  project: z.string().optional(),
  /** On a task's box: the task Enter opens. */
  task: z.string().optional(),
  /** On finished work: the stack that holds it. */
  stack: z.string().optional(),
  /** The words Find matches. */
  text: z.string(),
  /** What the status line says while the box is chosen, a line each. */
  says: z.array(z.string()).max(3),
});
export type CanvasBox = z.infer<typeof canvasBoxSchema>;

export const canvasFrameSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  ...rectShape,
  /** A stage's frame names its stage. */
  stage: stageIdSchema.nullable(),
  /** A stack of finished work: how many it holds while stacked, null while open. Absent on any other frame. */
  stackedBoxCount: z.number().int().nullable().optional(),
});
export type CanvasFrame = z.infer<typeof canvasFrameSchema>;

/** One stage of a project's own canvas, in ladder order. */
export const canvasStageSchema = z.strictObject({
  id: stageIdSchema,
  name: z.string(),
  passing: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  /** The stage the project works toward. */
  now: z.boolean(),
  /** The stage's frame, and the box the keys land on when they step to it. */
  frame: z.string(),
  first: z.string(),
});
export type CanvasStage = z.infer<typeof canvasStageSchema>;

/**
 * What Find matches behind a box that shows: inside a project while every
 * project shows, and behind a stack's top card on one project's canvas.
 */
export const canvasInnerSchema = z.strictObject({
  /** The project that holds it; empty on one project's canvas. */
  project: z.string(),
  box: z.string(),
  /** The stack that holds the box while finished work is stacked. */
  stack: z.string().optional(),
  text: z.string(),
});
export type CanvasInner = z.infer<typeof canvasInnerSchema>;

/**
 * When a project's results were last measured against its main line (how
 * many commits it moved since each), and whether the home is measuring now.
 */
export const canvasRecheckSchema = z.strictObject({
  at: z.number().nullable(),
  running: z.boolean(),
});
export type CanvasRecheck = z.infer<typeof canvasRecheckSchema>;

export const projectCanvasSchema = z.strictObject({
  /** The home's clock as it answered. */
  at: z.number(),
  /** Whether Project map is on; off answers an empty canvas. */
  on: z.boolean(),
  level: z.enum(["all", "project"]),
  /** The project a one-project canvas shows; null on every project's, and when the project is gone. */
  project: z.strictObject({ id: z.string(), name: z.string() }).nullable(),
  /** Why nothing is drawn: a layout fault, each named with its fix. Null when the canvas draws. */
  refused: z.string().nullable(),
  svg: z.string(),
  bounds: z.strictObject(rectShape),
  boxes: z.array(canvasBoxSchema),
  frames: z.array(canvasFrameSchema),
  /** The wires the arrows walk, by the boxes at their ends: a project to its goal, Now to Goal, a stage to the next. */
  wires: z.array(z.strictObject({ from: z.string(), to: z.string(), drawn: z.boolean() })),
  /** A project's stages, in order; empty on every project's canvas. */
  stages: z.array(canvasStageSchema),
  /** What Find matches that no box shows: each project's inside, or the work a stack holds behind its top card. */
  inner: z.array(canvasInnerSchema),
  /** Null on every project's canvas, where nothing is measured. */
  recheck: canvasRecheckSchema.nullable(),
  finished: z.enum(["stacked", "shown"]),
});
export type ProjectCanvas = z.infer<typeof projectCanvasSchema>;
