import {
  canvasAnswer,
  diagramOf,
  drawPlan,
  emptyCanvas,
  overviewOf,
} from "@shared/fork_projectCanvas/canvas";
import {
  type CanvasFacts,
  type CanvasProjectFacts,
  type CanvasTask,
  projectPlan,
} from "@shared/fork_projectCanvas/model";
import type {
  CanvasRecheck,
  ProjectCanvas,
  ProjectCanvasArgs,
} from "@shared/fork_projectCanvas/schema";
import { ProjectStagesRefusal } from "@shared/projectStages";
import { taskStatusOf } from "@shared/taskPresentation";
import type { ProjectView, TaskView } from "@shared/tasks";
import type { ProjectStagesService } from "./service";

/**
 * The project canvas at the home (docs/project-stages.md, "The canvas"): the
 * stored stages, gate results and task links of every project, or of one,
 * laid out and drawn as one answer.
 *
 * It answers from what is stored, at once. How far the main line moved since
 * each result costs git runs, so a one-project answer carries the last
 * measure it kept, says when that was and whether a new one runs, and starts
 * one in the background; when it ends, every reader is told and reads the
 * new counts (docs/project-stages.md, "Stale while it rechecks").
 */

/** A kept measure younger than this is not taken again by a read alone. */
export const RECHECK_AFTER_MS = 60_000;

export type ProjectCanvasDeps = {
  service: Pick<ProjectStagesService, "read" | "commitCounts" | "on">;
  /** The board's projects, for each one's key and counts. */
  projects: () => Pick<ProjectView, "id" | "key" | "name" | "archived" | "counts">[];
  /** The tasks with these ids as the canvas draws them (`canvasTasksOf`); none for an id the record lacks. */
  tasks: (taskIds: readonly string[]) => CanvasTask[];
  now: () => number;
  /** Tells every reader a project's canvas, or every one, may read differently. */
  changed: (projectId?: string) => void;
  /** Lays a plan out and draws it; the shared drawer unless a test names another. */
  draw?: typeof drawPlan;
};

type Measure = { at: number; counts: Map<string, number | null> };

/**
 * The linked tasks the canvas draws, from the record's rows: each with its
 * status in the board's words. Dropped work is left out: it is not finished
 * work, and nothing is left of it to do.
 */
export function canvasTasksOf(rows: readonly TaskView[], now: number): CanvasTask[] {
  return rows
    .filter((row) => row.status !== "dropped")
    .map((row) => ({
      id: row.id,
      key: row.key,
      title: row.title,
      finished: row.status === "done",
      word: taskStatusOf(row, now).word,
      onYou: row.waitingCardId !== null,
    }));
}

export class ProjectCanvases {
  private readonly kept = new Map<string, Measure>();
  private readonly running = new Map<string, Promise<void>>();
  /** The newest explicit ask each project's readers made (`again`). */
  private readonly asked = new Map<string, number>();
  private stopped = false;

  private readonly draw: typeof drawPlan;

  constructor(private readonly deps: ProjectCanvasDeps) {
    this.draw = deps.draw ?? drawPlan;
  }

  stop(): void {
    this.stopped = true;
  }

  /** Every measure still running has ended: a test's and a shutdown's wait. */
  async settled(): Promise<void> {
    await Promise.all([...this.running.values()]);
  }

  private recheckOf(projectId: string): CanvasRecheck {
    return { at: this.kept.get(projectId)?.at ?? null, running: this.running.has(projectId) };
  }

  /**
   * Starts a measure unless one runs: when none was kept, the kept one is
   * older than `RECHECK_AFTER_MS`, or a reader asked again since the last.
   */
  private recheck(projectId: string, again: number | undefined): void {
    if (this.stopped || this.running.has(projectId)) return;
    const kept = this.kept.get(projectId);
    const asks = again !== undefined && again > (this.asked.get(projectId) ?? 0);
    if (asks) this.asked.set(projectId, again);
    if (kept && !asks && this.deps.now() - kept.at < RECHECK_AFTER_MS) return;
    const run = this.deps.service
      .commitCounts(projectId)
      .then((counts) => {
        this.kept.set(projectId, { at: this.deps.now(), counts });
      })
      // A measure that failed keeps the last one; the results still show.
      .catch(() => {})
      .finally(() => {
        this.running.delete(projectId);
        if (!this.stopped) this.deps.changed(projectId);
      });
    this.running.set(projectId, run);
  }

  private async facts(): Promise<CanvasFacts & { on: boolean }> {
    const read = await this.deps.service.read();
    const board = new Map(this.deps.projects().map((project) => [project.id, project]));
    const tasks = new Map(
      this.deps
        .tasks([...new Set(read.projects.flatMap((view) => Object.keys(view.links)))])
        .map((task) => [task.id, task]),
    );
    const projects: CanvasProjectFacts[] = read.projects.map((view) => {
      const onBoard = board.get(view.projectId);
      const measure = this.kept.get(view.projectId);
      return {
        view: {
          ...view,
          gates: view.gates.map((reading) =>
            reading.latest
              ? {
                  ...reading,
                  latest: {
                    ...reading.latest,
                    commitsSince: measure?.counts.get(reading.latest.commit) ?? null,
                  },
                }
              : reading,
          ),
        },
        key: onBoard?.key ?? null,
        counts: onBoard
          ? {
              open: onBoard.counts.open + onBoard.counts.active,
              onYou: onBoard.counts.waitingOnYou,
            }
          : null,
        tasks: Object.keys(view.links).flatMap((taskId) => tasks.get(taskId) ?? []),
      };
    });
    return { on: read.on, ladder: read.ladder, tracks: read.tracks, projects };
  }

  /** The project `show-project-map` names, by id, key or name; null for every project's map. */
  shown(ref: string | undefined): { id: string; name: string } | null {
    if (!this.deps.service.on())
      throw new ProjectStagesRefusal(
        // i18n-exempt: a refusal served to the first mate
        "Project map is off in Settings, so there is no map to open. Turn it on first.",
      );
    if (ref === undefined) return null;
    const lower = ref.toLowerCase();
    const project = this.deps
      .projects()
      .find(
        (each) =>
          !each.archived &&
          (each.id === ref ||
            each.key.toLowerCase() === lower ||
            each.name.toLowerCase() === lower),
      );
    if (!project)
      throw new ProjectStagesRefusal(
        // i18n-exempt: a refusal served to the first mate
        `No project ${ref}. Read its id from the project map's current value.`,
      );
    return { id: project.id, name: project.name };
  }

  /** The canvas a page draws: every project's, or one project's. */
  async read(args: ProjectCanvasArgs): Promise<ProjectCanvas> {
    const about = {
      at: this.deps.now(),
      on: this.deps.service.on(),
      level: args.project === undefined ? ("all" as const) : ("project" as const),
      finished: args.finished ?? "stacked",
    };
    if (!about.on || args.probe) return emptyCanvas(about);
    const facts = await this.facts();
    const project = facts.projects.find((each) => each.view.projectId === args.project);
    if (args.project !== undefined && !project) return emptyCanvas(about);
    if (!project)
      return canvasAnswer(overviewOf(facts), { ...about, project: null, recheck: null }, this.draw);
    this.recheck(project.view.projectId, args.again);
    const recheck = this.recheckOf(project.view.projectId);
    return canvasAnswer(
      projectPlan(project, facts, { finished: about.finished, open: args.open ?? [], recheck }),
      { ...about, project: { id: project.view.projectId, name: project.view.name }, recheck },
      this.draw,
    );
  }

  /**
   * The same canvas as a card's figure: a diagram block the card tool draws,
   * for the first mate to put in a card's body as it is.
   */
  async figure(projectId: string | undefined): Promise<{ figure: string }> {
    const facts = await this.facts();
    if (!facts.on)
      throw new ProjectStagesRefusal(
        // i18n-exempt: a refusal served to the first mate
        "Project map is off in Settings, so there is no canvas to draw. Turn it on first.",
      );
    const project = facts.projects.find((each) => each.view.projectId === projectId);
    if (projectId !== undefined && !project)
      // i18n-exempt: a refusal served to the first mate
      throw new ProjectStagesRefusal(`There is no project ${projectId}.`);
    const plan = project
      ? projectPlan(project, facts, {
          finished: "stacked",
          open: [],
          recheck: { at: this.kept.get(project.view.projectId)?.at ?? null, running: false },
        })
      : overviewOf(facts);
    const { diagram } = diagramOf(plan);
    // A card draws no pile, so a stack's top card says what the stack is.
    const tops = new Map(
      plan.stacks.flatMap((stack) =>
        stack.collapsed && stack.contains[0] ? [[stack.contains[0], stack.title] as const] : [],
      ),
    );
    const boxes = diagram.boxes.map((box) => {
      const stack = tops.get(box.id);
      return stack
        ? { ...box, title: stack, lines: [box.title, ...(box.lines ?? [])].slice(0, 2) }
        : box;
    });
    const label = plan.label.replaceAll('"', "'");
    const data = JSON.stringify({ ...diagram, boxes }).replaceAll("</", "<\\/");
    return {
      figure: `<figure aria-label="${label}"><script type="application/json" data-inf-diagram>${data}</script></figure>`,
    };
  }
}
