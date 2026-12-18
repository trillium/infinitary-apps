import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import { FIRSTMATE_CARD_META } from "../../../src/shared/cards";
import { seedHostedOrigins, seedProject } from "../../e2e/projectSeed";
import type { HomeRead } from "../browserFreshHome";

/** A hosted project at a fixed id its tasks name. */
type Project = { repoId: string; name: string; key: string };

type Work = { id: string; title: string; repoId: string };

/**
 * A waiting card, about one of `work`'s tasks or, with no task, the first
 * mate's own; `related` are the tasks such a card names, whose projects its
 * row then shows. One put `aside` folds at the list's foot.
 */
type Row = { id: string; title: string; taskId?: string; related?: string[]; aside?: true };

type Input = { projects: Project[]; work: Work[]; rows: Row[] };

/** Each card's thread, read when the stage under the list prepares it. */
export const asked: HomeRead[] = [
  "card-web-1",
  "card-inf-1",
  "card-mate",
  "card-lab-1",
  "card-inf-2",
  "card-web-2",
  "card-mate-web",
].map((id) => ["inf:cards:thread", [id]]);

function repo(dir: string): string {
  const git = (...args: string[]) => execFileSync("git", args, { stdio: "pipe" });
  git("init", "--initial-branch=main", dir);
  git("-C", dir, "config", "user.name", "Test");
  git("-C", dir, "config", "user.email", "test@localhost");
  git("-C", dir, "commit", "--allow-empty", "-m", "init");
  return dir;
}

/**
 * Hosted projects with an idle task each, and a decision card waiting on the
 * captain for every row, the first most urgent: their priorities fall in
 * `rows`' order, so the stack holds them in it.
 */
export default function seed(userDataDir: string, { projects, work, rows }: Input): void {
  const stacked = rows.filter((row) => !row.aside).map((row) => row.id);
  if (stacked.join() !== asked.map(([, [id]]) => id).join())
    throw new Error("The seed reads the thread of each row it stacks, in order");
  const db = openDatabase(userDataDir);
  try {
    const now = Date.now();
    for (const project of projects)
      seedProject(db, {
        id: project.repoId,
        path: repo(join(userDataDir, project.name)),
        name: project.name,
        setupKind: "clone",
        origin: `https://github.com/o/${project.name}.git`,
        runsOn: null,
        delivery: "direct-pr",
        addedAt: now,
        key: project.key,
      });
    seedHostedOrigins(db, userDataDir);
    const tasks = new TaskService({ db, strict: true });
    for (const task of work) seedTask(tasks, { ...task, status: "idle" });
    const cards = new CardStore(db);
    rows.forEach((row, order) => {
      cards.upsert({
        id: row.id,
        ...(row.taskId ? { taskId: row.taskId } : {}),
        ...(row.aside ? { minimized: true as const } : {}),
        author: row.taskId ? "crewmate" : "firstmate",
        meta: row.taskId ? "crewmate" : FIRSTMATE_CARD_META,
        priority: 60 - order * 5,
        title: row.title,
        body: `<p>${row.title}</p>`,
        actions: [
          { id: "yes", label: "Yes", default: true },
          { id: "no", label: "Not yet" },
        ],
        status: "ready",
        createdAt: 1000 + order,
      });
      // The decision the first mate's card files, as `emit_card` files one: its
      // line keeps the tasks the card names.
      if (row.related)
        tasks.capture.fileDecision({
          id: `decision-${row.id}`,
          title: row.title,
          cardId: row.id,
          related: row.related,
        });
    });
  } finally {
    db.close();
  }
}
