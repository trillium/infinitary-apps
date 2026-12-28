import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import type { HomeRead } from "../browserFreshHome";

const CARD = "card-room-past";
const TASK = "room-record";

export const asked: HomeRead[] = [
  ["inf:cards:thread", [CARD]],
  ["inf:cards:past", [CARD]],
  ["inf:tasks:detail", [TASK]],
];

/** One long answered decision and one task with a long goal. */
export default function seed(userDataDir: string, { title }: { title: string }): void {
  const db = openDatabase(userDataDir);
  try {
    const lines = Array.from(
      { length: 60 },
      (_, n) =>
        `Part ${n + 1}. The first plan ships the login fix on Tuesday, the second a week on.`,
    );
    const cards = new CardStore(db);
    cards.upsert({
      id: CARD,
      author: "firstmate",
      meta: "firstmate",
      priority: 30,
      title,
      body: lines.map((line) => `<p>${line}</p>`).join(""),
      status: "ready",
      createdAt: 1000,
      actions: [
        { id: "later", label: "Not now" },
        { id: "go", label: "Approve", default: true },
      ],
    });
    cards.resolve(CARD, "go");
    seedTask(new TaskService({ db, strict: true }), {
      id: TASK,
      title: "Prepare the launch checklist",
      goal: lines.join("\n\n"),
      status: "queued",
      startPolicy: "on-request",
    });
  } finally {
    db.close();
  }
}
