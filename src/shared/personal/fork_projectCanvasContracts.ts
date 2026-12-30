/**
 * The project canvas as a panel reads it (`projects.map`;
 * docs/project-stages.md, "The canvas"). Type-only, as every panel contract
 * is; the home's own shapes are in `src/shared/fork_projectCanvas/schema.ts`.
 */

/** A stage of the release ladder, by its id. */
export type PanelStageId = "alpha-1" | "alpha-2" | "beta" | "pre-release" | "release";

export type PanelCanvasBox = {
  id: string;
  kind: "stage" | "project" | "goal" | "now" | "gate" | "task" | "other";
  x: number;
  y: number;
  width: number;
  height: number;
  /** The stage whose column or frame holds it; null for a box in none. */
  stage: PanelStageId | null;
  /** On a project's box and its goal's: the project Enter opens. */
  project?: string;
  /** On a task's box: the task Enter opens. */
  task?: string;
  /** On finished work: the stack that holds it. */
  stack?: string;
  /** The words Find matches. */
  text: string;
  /** What the status line says while the box is chosen, a line each. */
  says: string[];
};

export type PanelCanvasFrame = {
  id: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  stage: PanelStageId | null;
  /** A stack of finished work: how many it holds while stacked, null while open. Absent on any other frame. */
  stackedBoxCount?: number | null;
};

export type PanelCanvasStage = {
  id: PanelStageId;
  name: string;
  passing: number;
  total: number;
  /** The stage the project works toward. */
  now: boolean;
  frame: string;
  /** The box the keys land on when they step to the stage. */
  first: string;
};

/** What Find matches behind a box that shows: inside a project on every project's canvas, behind a stack's top card on one project's. */
export type PanelCanvasInner = {
  /** The project that holds it; empty on one project's canvas. */
  project: string;
  box: string;
  stack?: string;
  text: string;
};

/**
 * One level of the project canvas, laid out and drawn at the home. `svg` is
 * the drawing in the canvas's own units, which `bounds` frames; `boxes`,
 * `frames` and `wires` say where everything is, for choosing, finding and
 * stepping. `recheck` says when a project's results were last measured
 * against its main line and whether the home measures again now.
 */
export type PanelProjectCanvas = {
  at: number;
  /** Whether Project map is on; off answers an empty canvas. */
  on: boolean;
  level: "all" | "project";
  project: { id: string; name: string } | null;
  /** Why nothing is drawn: a layout fault, named with its fix. */
  refused: string | null;
  svg: string;
  bounds: { x: number; y: number; width: number; height: number };
  boxes: PanelCanvasBox[];
  frames: PanelCanvasFrame[];
  wires: { from: string; to: string; drawn: boolean }[];
  stages: PanelCanvasStage[];
  inner: PanelCanvasInner[];
  recheck: { at: number | null; running: boolean } | null;
  finished: "stacked" | "shown";
};

/** What `projects.map` takes: one project by id, how finished work shows, the stacks opened, and an ask to measure again; or only a probe. */
export type PanelProjectCanvasArgs = {
  /** Only whether Project map is on: the answer's `on`, with nothing drawn. */
  probe?: true;
  project?: string;
  finished?: "stacked" | "shown";
  open?: string[];
  again?: number;
};
