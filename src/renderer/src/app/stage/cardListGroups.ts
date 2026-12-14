import { pagedIndex, type StackEntry } from "../stack";

/**
 * The card list's groups by project (design skill CardStack, "The list
 * view"; docs/renderer.md, "The list view"). Pure: the list draws them and
 * the window's paging commands step through them, so both read one order.
 */

/** One group of rows: its project, null for the rows about no project, and its entries' indices in the stack's order. */
export type ListGroup = { projectId: string | null; indices: readonly number[] };

/**
 * The project an entry is about, by the rule the project focus holds cards
 * back with (`holdsBack`, docs/project-focus.md): its task's project, the
 * task a held view shows for a record, a crewmate tab or a browser. A card
 * about no task, or one whose task the board does not place, is about none.
 */
export function entryProject(
  entry: Pick<StackEntry, "taskId" | "recordTaskId" | "browserTaskId" | "crewmateTaskId">,
  projectOf: (taskId: string) => string | null,
): string | null {
  const taskId = entry.recordTaskId ?? entry.browserTaskId ?? entry.crewmateTaskId ?? entry.taskId;
  return taskId === undefined ? null : projectOf(taskId);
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
  entries: readonly Pick<
    StackEntry,
    "taskId" | "recordTaskId" | "browserTaskId" | "crewmateTaskId"
  >[],
  projectOf: (taskId: string) => string | null,
): { groups: readonly ListGroup[] | null; order: readonly number[] } {
  const groups = listGroups(entries.map((entry) => entryProject(entry, projectOf)));
  return { groups, order: drawnOrder(entries.length, groups) };
}
