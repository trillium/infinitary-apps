import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";

const CARD_ID = "card-where-it-goes";
const TASK_ID = "task-where-it-goes";

/** What the card-footer-whole-words test's story reads back. */
type Input = { title: string; actions: { id: string; label: string; default?: boolean }[] };

/** A crewmate's decision whose choices the test words as its story needs. */
export default function seed(userDataDir: string, input: Input): void {
  const db = openDatabase(userDataDir);
  try {
    const worktreeDir = join(userDataDir, "crew", "where-it-goes");
    mkdirSync(worktreeDir, { recursive: true });
    const tasks = new TaskService({ db, strict: true });
    seedTask(tasks, { id: TASK_ID, title: "Where it goes", status: "idle", worktreeDir });
    new CardStore(db).upsert({
      id: CARD_ID,
      taskId: TASK_ID,
      author: "crewmate",
      meta: "Where it goes",
      model: "claude-opus-5-5",
      priority: 30,
      title: input.title,
      body: "<p>Pick where this change goes.</p>",
      status: "ready",
      createdAt: Date.now(),
      width: "wide",
      actions: input.actions,
    });
  } finally {
    db.close();
  }
}
