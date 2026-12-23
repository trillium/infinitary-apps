import { createHash } from "node:crypto";
import type { OwedStep, OwedStepRow } from "@shared/owedStep";
import { shortTaskTitle } from "@shared/taskTitle";
import type { TaskCoverageFields } from "../storage/taskRecordTypes";
import type { TaskService } from "../tasks/taskService";

/**
 * Promised steps stay open (docs/task-capture.md, "Promised steps stay
 * open"; FORK-1158's part promised-steps, the captain's "keep promised next
 * steps as open items"). When the first mate's note or thread reply answers a
 * captain message and work is still promised, it lists each step in the typed
 * `owes` field; the host files each once as a task assigned to the first mate
 * (`WorkShape.doer`), as `fileFirstmateSteps` files a merge's steps. The task
 * is when-ready with nothing to wait for, so the ready sweep hands it over
 * and wakes the first mate; it stays on the first mate's list after a condense
 * until `settle_task` closes it with evidence or `update_task` drops it with
 * a reason. The host reads no card words: only the typed list and typed
 * facts about the message.
 */

/**
 * The id a step takes from the message, the card and its place, so a revision
 * or a restart finds it again while a later message answered on the same
 * card files its own steps.
 */
export function owedStepId(ask: string, cardId: string, index: number): string {
  return createHash("sha256").update(`owed:${ask}:${cardId}:${index}`).digest("hex").slice(0, 8);
}

export type OwedFiling = {
  /** The captain message the note or reply answers. */
  ask: string;
  /** The card or thread the steps were promised in. */
  cardId: string;
  /** The record of that card, when it has one: the steps are related to it and filed in its project. */
  recordId?: string;
  owes: readonly OwedStep[];
  /** Ties the captain's messages the action names to the new task, as the card's own filing does. */
  attach: (taskId: string) => void;
};

/**
 * Files each step the list names that no earlier write answering the same
 * message on the same card filed. A step whose place already holds a task,
 * open or closed, is left as it is. Returns the tasks filed now and how many
 * were already there.
 */
export function fileOwedSteps(
  tasks: TaskService,
  filing: OwedFiling,
): { filed: string[]; already: number } {
  const record = filing.recordId ? tasks.get(filing.recordId) : undefined;
  const filed: string[] = [];
  let already = 0;
  filing.owes.forEach((step, index) => {
    const id = owedStepId(filing.ask, filing.cardId, index);
    if (tasks.get(id)) {
      already += 1;
      return;
    }
    const created = tasks.create({
      id,
      kind: "work",
      title: shortTaskTitle(step.title),
      goal: step.goal,
      prompt: "",
      repoId: null,
      ...(record ? { projectId: record.projectId } : {}),
      // The app filed it, so the captain did not ask for its result (INF-4574 change 2).
      shape: { kind: "unclear", kind_source: "none", internal_step: true, doer: "firstmate" },
      startPolicy: "when-ready",
      actor: "host",
    });
    const mark: OwedStepRow = {
      ask: filing.ask,
      card: filing.cardId,
      index,
      title: step.title,
      goal: step.goal,
    };
    tasks.delivery.recordChangeEvidence(created.id, { owedStep: mark });
    if (record) tasks.graph.link(record.id, created.id, "related", "firstmate");
    filing.attach(created.id);
    filed.push(created.id);
  });
  return { filed, already };
}

/** What a write's result says about its `owes`, so the first mate never believes a dropped step is kept. */
export function owedResult(
  outcome: { filed: readonly string[]; already: number } | { notFiled: string },
): string {
  // i18n-exempt: served only to the first mate's model
  if ("notFiled" in outcome) return `No steps were filed: ${outcome.notFiled}.`;
  const parts = [
    // i18n-exempt: served only to the first mate's model
    outcome.filed.length
      ? `Filed ${outcome.filed.length === 1 ? "1 step" : `${outcome.filed.length} steps`} as your tasks: ${outcome.filed.join(", ")}.`
      : "",
    // i18n-exempt: served only to the first mate's model
    outcome.already ? `${outcome.already} already filed, left as they are.` : "",
  ];
  return parts.filter(Boolean).join(" ");
}

// i18n-exempt: a refusal served only to the first mate's model
export const owesOnOthersCard =
  "owes cannot ride a write on someone else's card, which files nothing. Send the steps in a note or reply of your own. Nothing was written.";

/** Whether a message's work has started: a crewmate began it, or the first mate holds a step for it. */
export function workStarted(tasks: TaskService, work: readonly TaskCoverageFields[]): boolean {
  return work.some(
    (task) =>
      task.startedAt !== null || task.status === "done" || tasks.starts.handedToFirstmate(task.id),
  );
}

/**
 * The refusal a note gets once when it answers a captain message that has
 * no work started and leaves `owes` out. A decision card, a note that passes
 * the list (empty included) and a call with the switch off are never refused.
 */
// i18n-exempt: a refusal served only to the first mate's model
export function owesRefusal(messageIds: readonly string[]): string {
  const named = messageIds.map((id) => `"${id}"`).join(", ");
  return `This note answers the captain's message ${named}, which has no work started. Pass owes: [{title, goal}], one entry per step you still owe it (each is filed as a task assigned to you and stays on your list until you close it with evidence or drop it with a reason), or owes: [] when nothing is owed, and send the note again. Nothing was shown.`;
}
