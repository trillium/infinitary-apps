import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import type { HomeRead } from "../browserFreshHome";

const CARD = "card-room-past";
const LIVE = "card-room-live";
const TASK = "room-record";

export const asked: HomeRead[] = [
  ["inf:cards:thread", [CARD]],
  ["inf:cards:thread", [LIVE]],
  ["inf:cards:past", [CARD]],
  ["inf:tasks:detail", [TASK]],
];

/** One long answered decision, one task with a long goal, and a live card waiting behind them. */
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
    // A live card waiting behind whatever entry the window shows.
    cards.upsert({
      id: LIVE,
      author: "firstmate",
      meta: "firstmate",
      priority: 40,
      title: "Choose the release window",
      body: "<p>Which window should the release take?</p>",
      status: "ready",
      createdAt: 2000,
      actions: [{ id: "go", label: "Approve", default: true }],
    });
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
