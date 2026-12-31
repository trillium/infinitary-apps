import * as m from "@shared/i18n/messages.generated";
import { taskLifecycleOpSchema } from "@shared/taskLifecycleOps";
import { uiActionOf } from "@shared/uiActions";
import { goToPlace } from "../app/goTo";
import { shownEntry } from "../app/stack";
import { useShellStore } from "../app/store";
import { taskKeyIndex } from "../cards/taskLinks";
import { actOnCardLine } from "./frameActs";
import { type HatTarget, namedTask } from "./hatTarget";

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

/** The task's id a hat sits on: the task its words name, else the task of the card it sits in. */
export async function taskIdOf(target: HatTarget): Promise<string> {
  const named = await namedTask(target);
  const id = named?.id ?? target.cardTaskId;
  if (!id) throw new Error(m.hatsAnswerNoTask());
  return id;
}

/**
 * Opens, closes or (with no direction) toggles the `<details>` section the
 * hat's words sit in: in the window itself, or in a card's or panel's page,
 * which only that page can reach. False when the words sit in no section.
 */
export async function foldSectionAt(target: HatTarget, open?: boolean): Promise<boolean> {
  if (target.at) {
    const { line, from, to } = target.at;
    const result = await actOnCardLine(line, { act: "fold", from, to, open });
    if (result === "moved") throw new Error(m.hatsAnswerMoved());
    return result === "done";
  }
  const section = target.element?.closest("details");
  if (!section) return false;
  section.open = open ?? !section.open;
  return true;
}

/** Window commands that show a task's own view, which a hat naming another task opens for that task. */
const TASK_VIEW_COMMANDS = new Set([
  "cards.show-info",
  "cards.show-crewmate",
  "cards.show-browser",
]);

/**
 * Window commands that act on the shown card or on its task, which a hat
 * outside every card cannot name. The commands that move through the card
 * list (next, previous, go to, minimize all) name no card and run anywhere.
 */
const CARD_COMMANDS = new Set([
  "cards.find",
  "cards.find-next",
  "cards.find-previous",
  "cards.cursor",
  "cards.select-words",
  "cards.next-revision",
  "cards.next-tab",
  "cards.previous-tab",
  "cards.choice-1",
  "cards.choice-2",
  "cards.choice-3",
  "cards.choice-4",
  "cards.done",
  "cards.decline",
  "cards.maximize",
  "cards.minimize",
  "cards.snooze",
  "cards.snooze-hour",
  "cards.snooze-tonight",
  "cards.snooze-tomorrow",
  "cards.point-at",
  "cards.thread",
  "cards.thread-new",
  "cards.sound",
  "cards.show-info",
  "cards.show-files",
  "cards.show-activity",
  "cards.show-crewmate",
  "cards.show-browser",
  "focus.card-actions",
  "cards.share",
  "cards.link-input",
  "cards.show-timeline",
  "cards.show-cards",
  "cards.next-question",
  "cards.previous-question",
  "cards.unanswered-question",
  "task.switch-model",
  "task.move-computer",
  "task.close-done",
  "task.edit-tags",
  "task.fast-path",
  "browser.control",
  "browser.page",
  "browser.address",
  "browser.card",
  "focus.card-reply",
  "focus.card-body",
]);

/** Shows another task's own view: its record, its crewmate's work or its browser. */
function showTaskView(id: string, taskId: string): boolean {
  if (!goToPlace("task", taskId)) return false;
  const shell = useShellStore.getState();
  if (id === "cards.show-crewmate") shell.openCrewmateView(taskId);
  else if (id === "cards.show-browser") shell.openBrowserView(taskId);
  return true;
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
  // The catalog's lines (`action.<catalog id>`) all need a value or a choice, and the window cannot import the catalog to tell one from a typo.
  if (!action && id.startsWith("action.")) throw new Error(m.hatsAnswerActionNotRun({ id }));
  if (!action || action.run === "window") {
    if (TASK_VIEW_COMMANDS.has(id)) {
      // A hat on another task's key or row opens that task's own view, never the shown card's.
      const named = await namedTask(target);
      if (named && named.id !== target.cardTaskId) {
        if (!showTaskView(id, named.id)) throw new Error(m.hatsAnswerNoTask());
        return;
      }
    }
    if (CARD_COMMANDS.has(id) && !target.cardId) throw new Error(m.hatsAnswerNoCard());
    await bringForward(target);
    const answer = await run(id);
    if (!answer.ran) throw new Error(answer.message || m.hatsAnswerUnknown({ id }));
    return;
  }
  if (action.run === "input") throw new Error(m.hatsAnswerNeedsInput({ id }));
  if (action.run === "control") throw new Error(m.hatsAnswerControl({ id }));
  if (action.run === "card:toggle-details") {
    if (!(await foldSectionAt(target))) throw new Error(m.hatsAnswerNoSection());
    return;
  }
  if (action.run === "card:open-page") {
    if (!target.cardId) throw new Error(m.hatsAnswerNoCard());
    const taskId = target.cardTaskId;
    if (!taskId) throw new Error(m.hatsAnswerNoTask());
    const answer = await window.infinitary.cards.openPage(target.cardId);
    if (answer.refusal) throw new Error(answer.refusal);
    if (answer.browser)
      useShellStore
        .getState()
        .openBrowserView(taskId, { cardId: target.cardId, ...answer.browser });
    return;
  }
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
    throw new Error(String((result as { text?: string }).text ?? ""));
}
