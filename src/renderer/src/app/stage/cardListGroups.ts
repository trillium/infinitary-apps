import { pagedIndex, type StackEntry } from "../stack";

/**
 * The card list's groups by project (design skill CardStack, "The list
 * view"; docs/renderer.md, "The list view"). Pure: the list draws them and
 * the window's paging commands step through them, so both read one order.
 */

/** One group of rows: its project, null for the rows about no project, and its entries' indices in the stack's order. */
export type ListGroup = { projectId: string | null; indices: readonly number[] };

/** What names an entry's project: the tasks it is about, and the projects a first mate card's row names. */
type Placed = Pick<
  StackEntry,
  "taskId" | "recordTaskId" | "browserTaskId" | "crewmateTaskId" | "projects"
>;

/** The board as last read: a task's project, null for one it does not place, and whether it lists a project. */
export type BoardPlaces = {
  projectOf: (taskId: string) => string | null;
  lists: (projectId: string) => boolean;
};

/**
 * The project an entry sits under: its task's, the task a held view shows
 * for a record, a crewmate tab or a browser; else the first project its row
 * names (`Card.projects`), so a heading never contradicts the row under it
 * (the captain's answer on FORK-534). The project focus reads the task
 * alone (`holdsBack`, docs/project-focus.md), so it never holds such a card
 * back. A project the board does not list has no name to head a group, as
 * none has before the board is read: that card sits under none.
 */
export function entryProject(entry: Placed, board: BoardPlaces): string | null {
  const taskId = entry.recordTaskId ?? entry.browserTaskId ?? entry.crewmateTaskId ?? entry.taskId;
  const placed = taskId === undefined ? null : board.projectOf(taskId);
  if (placed !== null) return placed;
  const named = entry.projects?.[0]?.projectId;
  return named !== undefined && board.lists(named) ? named : null;
}

/**
 * The rows' groups, one per project in the order of each project's first
 * row, so the stack's first entry stays the list's first row; each group
 * keeps the stack's order. Null while the rows are about fewer than two
 * projects: a list about one project, with or without rows about none, has
 * nothing to tell apart.
 */
export function listGroups(projects: readonly (string | null)[]): readonly ListGroup[] | null {
  const groups = new Map<string | null, number[]>();
  projects.forEach((project, index) => {
    const group = groups.get(project);
    if (group) group.push(index);
    else groups.set(project, [index]);
  });
  const named = [...groups.keys()].filter((project) => project !== null).length;
  if (named < 2) return null;
  return [...groups].map(([projectId, indices]) => ({ projectId, indices }));
}

/** The entries' indices in the order the list draws them. */
export function drawnOrder(count: number, groups: readonly ListGroup[] | null): readonly number[] {
  return groups
    ? groups.flatMap((group) => group.indices)
    : Array.from({ length: count }, (_, index) => index);
}

/**
 * The entry one step `dir` from `lit` in the drawn order, going round past
 * either end as the pager's arrows do (INF-4541).
 */
export function steppedRow(order: readonly number[], lit: number, dir: 1 | -1): number {
  const at = order.indexOf(lit);
  if (at < 0) return order[0] ?? 0;
  return order[pagedIndex(at, order.length, dir)] ?? lit;
}

/** The list's groups and drawn order for these entries. */
export function listOrder(
  entries: readonly Placed[],
  board: BoardPlaces,
): { groups: readonly ListGroup[] | null; order: readonly number[] } {
  const groups = listGroups(entries.map((entry) => entryProject(entry, board)));
  return { groups, order: drawnOrder(entries.length, groups) };
}
