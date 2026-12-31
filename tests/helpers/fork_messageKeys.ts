import type { Core } from "@core/index";
import { seedTask } from "@core/tasks/seedTask";

/** A key-shaped word that names no task on the home: no project has this short code. */
const NO_TASK = "F13-572";

/** A web address a reply writes alone, which links whether or not the phone links tasks and cards. */
const ADDRESS = "https://example.com/berths";

/**
 * The captain's screenshot as saved rounds: the first mate names a task it
 * started and one that is finished. A phone that joins or opens after this
 * reads a board that leaves the finished one out, so its key is the one the
 * phone has to ask the computer about. The next reply names that key alone,
 * since XCTest misses a link in a reply that holds two (replyReading.ts), and
 * the newest names the started task by its project, Scratch, and its number.
 */
export function nameTasksInReplies(core: Core) {
  const { tasks } = core.services;
  const task = (id: string, title: string) =>
    seedTask(tasks, {
      id,
      title,
      status: "idle",
      shape: { kind: "research", deliverable: "answer" },
    });
  const started = task("phone-message-started", "Re-scope agentic to Infinitary");
  const finished = task("phone-message-finished", "Share to Infinitary");
  tasks.close(finished.id, { status: "done", reason: "settled", actor: "host" });
  const answer = (id: string, at: number, question: string, reply: string) => {
    tasks.capture.openAsk({ id, at, text: question });
    tasks.capture.setAskReply(id, { text: reply });
    tasks.capture.setAskDelivery(id, "covered");
    tasks.capture.closeAsk(id, "closed");
    tasks.capture.markAnswered(id, null);
  };
  const now = Date.now();
  answer(
    "reading-names-address",
    now - 4500,
    "Where is the berth chart?",
    `The chart is at ${ADDRESS} today.`,
  );
  answer(
    "reading-names-started",
    now - 3000,
    "Can you please drive everything yourself?",
    `I started ${started.key}, “${started.title}”. ${finished.key} “${finished.title}” already existed, and the crewmate builds on it.`,
  );
  answer(
    "reading-names-finished",
    now - 1500,
    "Which one is already done?",
    `${finished.key} is already done, and ${NO_TASK} names no task.`,
  );
  const byName = `scratch${started.key.slice(started.key.indexOf("-"))}`;
  answer("reading-names-project", now, "And the other one?", `${byName} is still going.`);
  return {
    key: finished.key,
    title: finished.title,
    noTask: NO_TASK,
    address: ADDRESS,
    byName,
    byNameTitle: started.title,
  };
}
