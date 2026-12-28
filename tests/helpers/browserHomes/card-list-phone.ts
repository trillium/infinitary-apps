import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import type { HomeRead } from "../browserFreshHome";

type Row = { title: string; author: "crewmate" | "firstmate"; task?: string; decision?: true };
type Input = { rows: Row[]; aside: Row };

const idOf = (index: number) => `list-phone-${index + 1}`;

/** Each card's thread, read when the stage under the list prepares it. */
export const asked: HomeRead[] = Array.from({ length: 5 }, (_, i) => [
  "inf:cards:thread",
  [idOf(i)],
]);

/**
 * Ready cards in the stack, the first on top: crewmate decisions and notes,
 * some about a task, and a first mate note, so the rows draw every kind of
 * key the list does; then `aside`, put aside, so the list folds it at its foot.
 */
export default function seed(userDataDir: string, { rows, aside }: Input): void {
  if (rows.length !== asked.length)
    throw new Error(`The seed stacks exactly ${asked.length} cards`);
  const db = openDatabase(userDataDir);
  try {
    const tasks = new TaskService({ db, strict: true });
    const cards = new CardStore(db);
    for (const [index, row] of [...rows, aside].entries()) {
      const task = row.task
        ? seedTask(tasks, { id: `task-${idOf(index)}`, title: row.task, status: "idle" })
        : undefined;
      cards.upsert({
        id: idOf(index),
        ...(row === aside ? { minimized: true as const } : {}),
        author: row.author,
        meta: row.author,
        ...(task ? { taskId: task.id } : {}),
        priority: 25,
        title: row.title,
        body: `<p>${row.title}.</p>`,
        actions: row.decision
          ? [
              { id: "yes", label: "Approve", default: true },
              { id: "no", label: "Not now" },
            ]
          : [],
        status: "ready",
        createdAt: 1000 + index,
      });
    }
  } finally {
    db.close();
  }
}
