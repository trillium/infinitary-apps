import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import type { HomeRead } from "../browserFreshHome";

/**
 * Two stories seed from here, told apart by their input: the room story
 * gives rows with titles, the laptop story titles alone and a first mate card.
 */
type Row = { title: string; task?: string };
type RoomInput = { waiting: Row[]; aside: Row[] };
/**
 * The laptop story: the decisions waiting on the stage, the crewmates' cards
 * put aside, and the first mate's own card put aside about a task, which its
 * row names by that task's project before First mate.
 */
type LaptopInput = { waiting: string[]; aside: string[]; firstmate: string };
type Input = RoomInput | LaptopInput;

const WAITING = 14;
const idOf = (index: number) => `list-room-${index + 1}`;
const LAPTOP_WAITING = 12;
const waitingId = (index: number) => `room-waiting-${index + 1}`;

/** Each waiting card's thread, read when the stage under the list shows or prepares it. */
export const asked: HomeRead[] = [
  ...Array.from({ length: WAITING }, (_, i): HomeRead => ["inf:cards:thread", [idOf(i)]]),
  ...Array.from({ length: LAPTOP_WAITING }, (_, i): HomeRead => [
    "inf:cards:thread",
    [waitingId(i)],
  ]),
];

export default function seed(userDataDir: string, input: Input): void {
  if ("firstmate" in input) seedLaptop(userDataDir, input);
  else seedRoom(userDataDir, input);
}

/**
 * Ready crewmate decisions in the stack, the first on top, some about a
 * task; then `aside`, put aside, so the list folds them at its foot.
 */
function seedRoom(userDataDir: string, { waiting, aside }: RoomInput): void {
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

function seedLaptop(userDataDir: string, { waiting, aside, firstmate }: LaptopInput): void {
  if (waiting.length !== LAPTOP_WAITING)
    throw new Error(`The seed stacks exactly ${LAPTOP_WAITING} waiting cards`);
  const db = openDatabase(userDataDir);
  try {
    const tasks = new TaskService({ db, strict: true });
    const cards = new CardStore(db);
    const decision = [
      { id: "yes", label: "Approve", default: true },
      { id: "no", label: "Not now" },
    ];
    for (const [index, title] of waiting.entries()) {
      const task = seedTask(tasks, { id: `room-task-${index + 1}`, title, status: "idle" });
      cards.upsert({
        id: waitingId(index),
        author: "crewmate",
        meta: "crewmate",
        taskId: task.id,
        priority: 20,
        title,
        body: `<p>${title}.</p>`,
        actions: decision,
        status: "ready",
        createdAt: 10_000 + index,
      });
    }
    for (const [index, title] of aside.entries()) {
      const task = seedTask(tasks, { id: `room-aside-task-${index + 1}`, title, status: "idle" });
      cards.upsert({
        id: `room-aside-${index + 1}`,
        author: "crewmate",
        meta: "crewmate",
        taskId: task.id,
        priority: 20,
        title,
        body: `<p>${title}.</p>`,
        actions: decision,
        status: "ready",
        minimized: true,
        createdAt: 5_000 + index,
      });
    }
    const about = seedTask(tasks, { id: "room-firstmate-task", title: firstmate, status: "idle" });
    cards.upsert({
      id: "room-firstmate",
      author: "firstmate",
      meta: "firstmate",
      taskId: about.id,
      priority: 20,
      title: firstmate,
      body: `<p>${firstmate}?</p>`,
      actions: decision,
      status: "ready",
      minimized: true,
      createdAt: 4_000,
    });
  } finally {
    db.close();
  }
}
