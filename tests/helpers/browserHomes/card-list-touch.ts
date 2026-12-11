import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import type { HomeRead } from "../browserFreshHome";

type Row = { title: string; task: string; note?: true };
type Input = { rows: Row[] };

const idOf = (index: number) => `list-touch-${index + 1}`;

/** Each card's thread, read when the stage under the list prepares it. */
export const asked: HomeRead[] = Array.from({ length: 2 }, (_, i) => [
  "inf:cards:thread",
  [idOf(i)],
]);

/**
 * Ready crewmate cards about tasks, the first on top: a decision, whose row
 * offers Put aside, and a note, whose row also offers its acknowledgement.
 */
export default function seed(userDataDir: string, { rows }: Input): void {
  if (rows.length !== asked.length)
    throw new Error(`The seed stacks exactly ${asked.length} cards`);
  const db = openDatabase(userDataDir);
  try {
    const tasks = new TaskService({ db, strict: true });
    const cards = new CardStore(db);
    for (const [index, row] of rows.entries()) {
      const task = seedTask(tasks, { id: `task-${idOf(index)}`, title: row.task, status: "idle" });
      cards.upsert({
        id: idOf(index),
        author: "crewmate",
        meta: "crewmate",
        taskId: task.id,
        priority: 25,
        title: row.title,
        body: `<p>${row.title}.</p>`,
        actions: row.note
          ? []
          : [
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
