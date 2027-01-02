import type { PanelProject, PanelTaskBoard, PanelTaskRow } from "@infinitary/contracts";
import {
  closedPastWeek,
  type NowGroup,
  nowGroupsOf,
  taskStatusOf,
  workingLightOf,
} from "@infinitary/ui";

/**
 * What a project's card and the Projects rail list say of the board
 * (docs/fork_project-cards.md). Pure, so the panel and the card draw it and a unit
 * test reads it. Which group a task is in is the app's shared rule, the one
 * the Tasks panel and the task board name their lanes by (`nowGroupsOf`).
 */

/** How many rows a section shows before it pages: the task board's own lane page (`BOARD_COLUMN_PAGE`). */
export const SECTION_PAGE = 5;

/** How many held-back tasks, and how many done tasks, the card names. */
export const HOLDS_SHOWN = 3;
export const DONE_SHOWN = 3;

/** A card's id on the stack: one card per project. */
export const projectCardId = (projectId: string): string => `project:${projectId}`;

/**
 * Each task's group as the Tasks panel reads it, with work closed before the
 * board's week kept out of Done, as a plan held on the board only as the
 * parent of open parts would otherwise list there (`closedPastWeek`).
 */
export function groupsOf(board: PanelTaskBoard): ReadonlyMap<string, NowGroup | null> {
  const groups = new Map(nowGroupsOf(board));
  for (const task of board.tasks) {
    if (groups.get(task.id) === "landed" && closedPastWeek(task, board.at)) {
      groups.set(task.id, null);
    }
  }
  return groups;
}

/** A started task is live while it is open or active; closed work is never counted as held back. */
const isLive = (task: PanelTaskRow): boolean => task.status === "open" || task.status === "active";

export type ProjectCounts = {
  waiting: number;
  workingNow: number;
  open: number;
  doneWeek: number;
};

/** An open task, how many live tasks wait on it, and their keys. */
export type HeldBack = { task: PanelTaskRow; frees: number; freed: string[] };

export type ProjectCard = {
  project: PanelProject;
  counts: ProjectCounts;
  waiting: PanelTaskRow[];
  /** Working now first, then idle; each in the order of its latest change. */
  working: PanelTaskRow[];
  holds: HeldBack[];
  /** Queued first, then Backlog. */
  next: PanelTaskRow[];
  done: PanelTaskRow[];
};

/** A project's counts from its tasks, by the one rule the card and the rail share. */
function countsOf(
  tasks: readonly PanelTaskRow[],
  groups: ReadonlyMap<string, NowGroup | null>,
): ProjectCounts {
  const counts = { waiting: 0, workingNow: 0, open: 0, doneWeek: 0 };
  for (const task of tasks) {
    const group = groups.get(task.id);
    if (group === "waiting") counts.waiting += 1;
    if (group === "working" && workingLightOf(task) === "now") counts.workingNow += 1;
    if (group === "landed") counts.doneWeek += 1;
    if (isLive(task)) counts.open += 1;
  }
  return counts;
}

const newestFirst = (a: PanelTaskRow, b: PanelTaskRow): number =>
  b.updatedAt - a.updatedAt || a.createdAt - b.createdAt;

const queueOrder = (a: PanelTaskRow, b: PanelTaskRow): number =>
  a.priority - b.priority || a.createdAt - b.createdAt;

/**
 * The open tasks of `tasks` whose finishing frees the most live tasks: those
 * that name it in `blockedBy`, in any project. Only open work holds anything,
 * and only a live task is held, so a blocker listed on a task that has
 * since closed frees nothing. The most freed first, then the older task;
 * tasks that free none are left out.
 */
export function heldBackOf(
  tasks: readonly PanelTaskRow[],
  board: Pick<PanelTaskBoard, "tasks">,
): HeldBack[] {
  const freed = new Map<string, string[]>();
  for (const task of board.tasks) {
    if (!isLive(task)) continue;
    for (const key of new Set(task.blockedBy))
      freed.set(key, [...(freed.get(key) ?? []), task.key]);
  }
  return tasks
    .filter((task) => task.status === "open" || task.status === "active")
    .map((task) => ({
      task,
      frees: freed.get(task.key)?.length ?? 0,
      freed: freed.get(task.key) ?? [],
    }))
    .filter((held) => held.frees > 0)
    .sort((a, b) => b.frees - a.frees || a.task.createdAt - b.task.createdAt)
    .slice(0, HOLDS_SHOWN);
}

/** One project's card from the board, or null for a project the board does not list. */
export function projectCardOf(board: PanelTaskBoard, projectId: string): ProjectCard | null {
  const project = board.projects.find((candidate) => candidate.id === projectId);
  if (!project) return null;
  const groups = groupsOf(board);
  const mine = board.tasks.filter((task) => task.projectId === projectId);
  const inGroup = (group: NowGroup) => mine.filter((task) => groups.get(task.id) === group);
  const waiting = inGroup("waiting").sort(newestFirst);
  const working = inGroup("working").sort(
    (a, b) =>
      Number(workingLightOf(b) === "now") - Number(workingLightOf(a) === "now") ||
      newestFirst(a, b),
  );
  const next = [...inGroup("queued").sort(queueOrder), ...inGroup("backlog").sort(queueOrder)];
  const done = inGroup("landed").sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0));
  return {
    project,
    counts: countsOf(mine, groups),
    waiting,
    working,
    holds: heldBackOf(mine, board),
    next,
    done: done.slice(0, DONE_SHOWN),
  };
}

export type RailProject = { project: PanelProject; counts: ProjectCounts };

/**
 * The projects with open work for the rail list, the one with the most
 * waiting on you first, then by name. A project with nothing open is not
 * listed; its card still opens from command search. The board is grouped
 * once and each task counted in its own project, never a whole card a project.
 */
export function railProjectsOf(board: PanelTaskBoard): RailProject[] {
  const groups = groupsOf(board);
  const byProject = new Map<string, PanelTaskRow[]>();
  for (const task of board.tasks) {
    byProject.set(task.projectId, [...(byProject.get(task.projectId) ?? []), task]);
  }
  return board.projects
    .filter((project) => !project.archived)
    .flatMap((project) => {
      const counts = countsOf(byProject.get(project.id) ?? [], groups);
      return counts.open > 0 ? [{ project, counts }] : [];
    })
    .sort(
      (a, b) => b.counts.waiting - a.counts.waiting || a.project.name.localeCompare(b.project.name),
    );
}

/** The rows of page `page` (from 0), clamped to the pages there are. */
export function pageOf<T>(
  rows: readonly T[],
  page: number,
  size = SECTION_PAGE,
): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(Math.max(0, page), pages - 1);
  return { rows: rows.slice(at * size, (at + 1) * size), page: at, pages };
}

/** Whether a working row is held on a check, so its line says so instead of its latest report. */
export function checksWait(task: PanelTaskRow): "checks" | "batch" | null {
  const wait = taskStatusOf(task).wait;
  return wait === "checks" || wait === "batch" ? wait : null;
}
