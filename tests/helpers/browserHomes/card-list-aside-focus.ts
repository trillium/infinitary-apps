import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import type { HomeRead } from "../browserFreshHome";

type Row = { title: string; task?: string };
type Input = { waiting: Row[]; aside: Row[] };

const WAITING = 3;
const idOf = (index: number) => `aside-focus-${index + 1}`;

/** Each waiting card's thread, read when the stage under the list prepares it. */
export const asked: HomeRead[] = Array.from({ length: WAITING }, (_, i) => [
  "inf:cards:thread",
  [idOf(i)],
]);

/**
 * Ready crewmate decisions in the stack, the first on top, some about a
 * task; then `aside`, put aside, so the list folds them at its foot.
 */
export default function seed(userDataDir: string, { waiting, aside }: Input): void {
  if (waiting.length !== WAITING) throw new Error(`The seed stacks exactly ${WAITING} cards`);
  const db = openDatabase(userDataDir);
  try {
    const tasks = new TaskService({ db, strict: true });
    const cards = new CardStore(db);
    for (const [index, row] of [...waiting, ...aside].entries()) {
      const task = row.task
        ? seedTask(tasks, { id: `task-${idOf(index)}`, title: row.task, status: "idle" })
        : undefined;
      cards.upsert({
        id: idOf(index),
        ...(index >= waiting.length ? { minimized: true as const } : {}),
        author: "crewmate",
        meta: "crewmate",
        ...(task ? { taskId: task.id } : {}),
        priority: 25,
        title: row.title,
        body: `<p>${row.title}.</p>`,
        actions: [
          { id: "yes", label: "Approve", default: true },
          { id: "no", label: "Not now" },
        ],
        status: "ready",
        createdAt: 1000 + index,
      });
    }
  } finally {
    db.close();
  }
}
