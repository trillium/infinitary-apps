import { taskLifecycleOpSchema } from "@shared/cardEffects";
import { uiActionOf } from "@shared/uiActions";
import { goToPlace, taskNamed } from "../app/goTo";
import { shownEntry } from "../app/stack";
import { useShellStore } from "../app/store";
import { taskKeyIndex } from "../cards/taskLinks";
import type { HatTarget } from "./hatTarget";

// i18n-exempt: the answers of a Talon command, read where Talon prints them and in the hat status line
export const ACTION_WORDS = {
  unknown: (id: string) => `Infinitary has no command ${id}`,
  needsInput: (id: string) =>
    `${id} needs words, a choice or a file that a spoken command does not carry`,
  noTask: "There is no task under that hat",
  refused: (text: string) => text,
};

/** Asks the shell page to run a window command by its id. */
export type RunWindowCommand = (id: string) => Promise<{ ran: boolean; message: string }>;

/** Brings the card or task a hat sits on forward, so a window command acts on it and not on the one shown. */
function bringForward(target: HatTarget): void {
  const shown = shownEntry(useShellStore.getState())?.id;
  if (target.cardId && target.cardId !== shown) goToPlace("card", target.cardId);
}

/** The task's id a hat sits on, from the card's task or a key in its words. */
async function taskIdOf(target: HatTarget): Promise<string> {
  if (target.taskId) return target.taskId;
  if (target.taskKey) {
    const task = (await taskNamed(target.taskKey)) ?? undefined;
    if (task) return task.id;
  }
  throw new Error(ACTION_WORDS.noTask);
}

/**
 * Runs the command a word is tied to on the card or task under the hat
 * (docs/talon-door.md, "Command ids"): a window command of the catalog or a
 * panel, run as command search runs it; or an action's id, which the table of
 * `src/shared/uiActions.ts` says how to run. A refusal is thrown in words.
 */
export async function runCommandOn(
  id: string,
  target: HatTarget,
  run: RunWindowCommand,
): Promise<void> {
  const action = uiActionOf(id);
  if (!action || action.run === "window") {
    bringForward(target);
    const answer = await run(id);
    if (!answer.ran) throw new Error(answer.message || ACTION_WORDS.unknown(id));
    return;
  }
  if (action.run === "input") throw new Error(ACTION_WORDS.needsInput(id));
  const taskId = await taskIdOf(target);
  const [, op] = action.run.split(":") as [string, string];
  if (action.run === "task:open") {
    goToPlace("task", taskId);
    return;
  }
  const result =
    action.run === "task:pin"
      ? await window.infinitary.task.pin(taskId, !taskKeyIndex.byId(taskId)?.pinnedAt)
      : action.run === "task:interrupt"
        ? await window.infinitary.task.interrupt(taskId)
        : action.run === "task:browser-stop"
          ? await window.infinitary.browser.stop(taskId)
          : action.run === "task:browser-reopen"
            ? await window.infinitary.browser.reopen(taskId)
            : await window.infinitary.task.run(taskId, taskLifecycleOpSchema.parse(op));
  if (result && typeof result === "object" && "ok" in result && result.ok === false)
    throw new Error(ACTION_WORDS.refused(String((result as { text?: string }).text ?? "")));
}
