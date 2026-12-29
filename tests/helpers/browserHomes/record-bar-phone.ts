import { join } from "node:path";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import { RECORD_BAR_TASK as TASK_ID } from "../../fixtures/recordBarPhone";
import type { HomeRead } from "../browserFreshHome";

const CARD_ID = "card-record-bar-phone";

/** The decision's thread, read when it shows, and the task's record. */
export const asked: HomeRead[] = [
  ["inf:cards:thread", [CARD_ID]],
  ["inf:tasks:detail", [TASK_ID]],
];

/**
 * A started task whose crewmate waits on a decision card, so its record's
 * action bar offers Drop task, Close as done and Show the card.
 */
export default function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    seedTask(new TaskService({ db, strict: true }), {
      id: TASK_ID,
      title: "Add a Theme toggle to Settings",
      status: "idle",
      worktreeDir: join(userDataDir, "crew", TASK_ID),
    });
    new CardStore(db).upsert({
      id: CARD_ID,
      taskId: TASK_ID,
      title: "Which theme should Settings open on?",
      author: "crewmate",
      meta: "crewmate",
      priority: 20,
      body: "<p>The toggle is in. Pick the theme Settings opens on.</p>",
      status: "ready",
      createdAt: Date.now(),
      actions: [
        { id: "light", label: "Light", default: true },
        { id: "dark", label: "Dark" },
      ],
    });
  } finally {
    db.close();
  }
}
