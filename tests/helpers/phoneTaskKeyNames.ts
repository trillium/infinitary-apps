import type { Core } from "@core/index";
import { seedTask } from "@core/tasks/seedTask";
import { displayTaskKey, projectNameParts } from "@shared/taskKeys";

/**
 * A task's key as a phone draws it with Write task keys with project names, which ships on: the window's own drawing
 * (docs/task-keys.md, "On the phone"), for a phone journey to read a card's head and the record against.
 */
export function phoneShownKey(core: Core, taskId: string): string {
  const key = core.services.tasks.get(taskId)?.key ?? "";
  return displayTaskKey(key, projectNameParts(core.services.taskProtocol.board().projects));
}

/** The project of the captain's own picture, whose name the card bar's key cannot fit beside the card's kind. */
const LONG_PROJECT = { name: "firstmate-share", key: "FIS" };

/**
 * The captain's choice for a long project name the card bar cuts: a decision about a task of firstmate-share, whose
 * head names the project in full on a line of its own. The task waits on another of the project's tasks, so its
 * record's Waiting on banner writes that task's key. It joins the cards already up, so a journey can go on to them.
 * Answers the card's title, the key the bar draws, the project name the head's line reads, and the stored and drawn
 * key of the task it waits on.
 */
export async function raiseLongProjectCard(core: Core): Promise<{
  title: string;
  shownKey: string;
  project: string;
  blockerKey: string;
  blockerShownKey: string;
}> {
  const repoId =
    core.services.repos.list().find((repo) => repo.name === LONG_PROJECT.name)?.id ??
    (await core.dispatch("inf:repos:setup", [{ kind: "init", ...LONG_PROJECT }])).repo.id;
  const seeded = (id: string, title: string, blockedBy: string[] = []) =>
    core.services.tasks.get(id) ??
    seedTask(core.services.tasks, {
      id,
      title,
      status: "idle",
      startPolicy: "on-request",
      repoId,
      blockedBy,
    });
  const blocker = seeded("phone-long-project-draft", "Draft the share page");
  const task = seeded("phone-long-project", "Publish the share page", [blocker.id]);
  const cards = core.services.supervisor.cards;
  const title = "Publish the share page now?";
  cards.emitCrewmateCard(
    task.id,
    {
      id: "long-project",
      title,
      body: "<p>The share page passed its checks and is ready to publish.</p>",
      actions: [
        { id: "publish", label: "Publish", default: true },
        { id: "later", label: "Not now" },
      ],
    },
    task.title,
    "Opus 5.5",
    "on Mac mini",
  );
  cards.closeOut({ kind: "crewmate", taskId: task.id }, "idle");
  cards.flushBroadcast();
  return {
    title,
    shownKey: phoneShownKey(core, task.id),
    project: LONG_PROJECT.name,
    blockerKey: blocker.key,
    blockerShownKey: phoneShownKey(core, blocker.id),
  };
}
