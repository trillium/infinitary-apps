import type { RiskAssessment } from "@shared/risk";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import type { HomeRead } from "../browserFreshHome";

const CARD_ID = "mini-map-risk";
const TASK_ID = "export-files-task";

/** The card's thread, which the window reads when the card shows. */
export const asked: HomeRead[] = [["inf:cards:thread", [CARD_ID]]];

type Input = { title: string; body: string; risk: RiskAssessment };

/**
 * A crewmate's Full card on a finished task carrying its declared risk, so
 * the card draws the risk chart in its top corner as a merge card does: the
 * declaration's own refusals are the card tool's and the supervisor's tests.
 */
export default function seed(userDataDir: string, { title, body, risk }: Input): void {
  const db = openDatabase(userDataDir);
  try {
    const task = seedTask(new TaskService({ db, strict: true }), {
      id: TASK_ID,
      title: "Trim the quarterly export",
      status: "completed",
    });
    new CardStore(db).upsert({
      id: CARD_ID,
      taskId: task.id,
      author: "crewmate",
      priority: 15,
      title,
      meta: task.title,
      model: "Mock Model",
      body,
      status: "ready",
      createdAt: Date.now(),
      actions: [],
      width: "full",
      risk,
    });
  } finally {
    db.close();
  }
}
