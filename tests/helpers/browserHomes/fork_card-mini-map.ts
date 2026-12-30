import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { CardWidth } from "@shared/cards";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import type { HomeRead } from "../browserFreshHome";

type Shown = { title: string; body: string; width?: CardWidth };

type Input = { notes: Shown[] };

const MOST = 2;

const TASK_ID = "export-files-task";

/** Each note's thread, read when it shows or is prepared, and the task's record and live words, read when its Crewmate tab shows. */
export const asked: HomeRead[] = [
  ...Array.from({ length: MOST }, (_, i): HomeRead => ["inf:cards:thread", [`mini-map-${i + 1}`]]),
  ["inf:tasks:detail", [TASK_ID]],
  ["inf:tasks:crewmate:live", [TASK_ID]],
];

/**
 * A crewmate holding for the captain under the notes it showed in one turn,
 * each as wide as the test names it, the first shown first.
 */
export default function seed(userDataDir: string, { notes }: Input): void {
  if (notes.length > MOST) throw new Error(`The seed shows at most ${MOST} notes`);
  const db = openDatabase(userDataDir);
  try {
    // A real idle task has a working copy; without one, boot starts it again.
    const worktreeDir = join(userDataDir, "crew", "export-files");
    mkdirSync(worktreeDir, { recursive: true });
    const task = seedTask(new TaskService({ db, strict: true }), {
      id: TASK_ID,
      title: "Trim the quarterly export",
      status: "idle",
      worktreeDir,
      outcome: "The notes are up.",
    });
    const store = new CardStore(db);
    for (const [index, note] of notes.entries()) {
      store.upsert({
        id: `mini-map-${index + 1}`,
        taskId: task.id,
        author: "crewmate",
        priority: 15,
        title: note.title,
        meta: task.title,
        model: "Mock Model",
        body: note.body,
        status: "ready",
        // The stage shows the oldest waiting note first.
        createdAt: Date.now() + index,
        actions: [],
        ...(note.width ? { width: note.width } : {}),
      });
    }
  } finally {
    db.close();
  }
}
