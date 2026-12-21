import * as m from "@shared/i18n/messages.generated";
import { taskLifecycleOpSchema } from "@shared/cardEffects";
import { uiActionOf } from "@shared/uiActions";
import { goToPlace, taskNamed } from "../app/goTo";
import { shownEntry } from "../app/stack";
import { useShellStore } from "../app/store";
import { taskKeyIndex } from "../cards/taskLinks";
import type { HatTarget } from "./hatTarget";

/** Asks the shell page to run a window command by its id. */
export type RunWindowCommand = (id: string) => Promise<{ ran: boolean; message: string }>;

const FORWARD_WAIT_MS = 1_000;

/**
 * Brings the card a hat sits on forward and waits until the stage shows it,
 * so a window command acts on that card and not on the one shown before. A
 * hat on no card leaves the shown card as it is.
 */
async function bringForward(target: HatTarget): Promise<void> {
  const shownNow = () => shownEntry(useShellStore.getState())?.id;
  if (!target.cardId || target.cardId === shownNow()) return;
  if (!goToPlace("card", target.cardId)) throw new Error(m.hatsAnswerNoCard());
  const cardId = target.cardId;
  await new Promise<void>((resume, refuse) => {
    const stop = (): void => {
      unsubscribe();
      window.clearTimeout(timer);
    };
    const unsubscribe = useShellStore.subscribe(() => {
      if (shownNow() !== cardId) return;
      stop();
      // The stage registers the card it shows after it draws it.
      requestAnimationFrame(() => setTimeout(resume, 0));
    });
    const timer = window.setTimeout(() => {
      stop();
      refuse(new Error(m.hatsAnswerNoCard()));
    }, FORWARD_WAIT_MS);
    if (shownNow() === cardId) {
      stop();
      resume();
    }
  });
}

/** The task's id a hat sits on, from a key in its words or the card's task. */
export async function taskIdOf(target: HatTarget): Promise<string> {
  if (target.taskId) return target.taskId;
  if (target.taskKey) {
    const task = (await taskNamed(target.taskKey)) ?? undefined;
    if (task) return task.id;
  }
  throw new Error(m.hatsAnswerNoTask());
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
    await bringForward(target);
    const answer = await run(id);
    if (!answer.ran) throw new Error(answer.message || m.hatsAnswerUnknown({ id }));
    return;
  }
  if (action.run === "input") throw new Error(m.hatsAnswerNeedsInput({ id }));
  if (action.run === "control") throw new Error(m.hatsAnswerControl({ id }));
  if (action.run === "card:toggle-details") {
    const section = target.element?.closest("details");
    if (!section) throw new Error(m.hatsAnswerNoSection());
    section.open = !section.open;
    return;
  }
  const taskId = await taskIdOf(target);
  if (action.run === "card:open-page") {
    if (!target.cardId) throw new Error(m.hatsAnswerNoCard());
    const answer = await window.infinitary.cards.openPage(target.cardId);
    if (answer.refusal) throw new Error(answer.refusal);
    if (answer.browser)
      useShellStore
        .getState()
        .openBrowserView(taskId, { cardId: target.cardId, ...answer.browser });
    return;
  }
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
    throw new Error(String((result as { text?: string }).text ?? ""));
}
