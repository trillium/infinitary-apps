import * as m from "@shared/i18n/messages.generated";
import { useShellStore } from "../app/store";
import { offersPointAt } from "../cards/annotationBridge";
import { taskKeyIndex } from "../cards/taskLinks";
import { controllerOf } from "../plugins/frames/frameFocus";
import { showHatNotice } from "./hatsState";
import type { HatTarget } from "./hatTarget";
import { foldSectionAt, type RunWindowCommand, runCommandOn, taskIdOf } from "./uiActionRun";

let runner: RunWindowCommand | null = null;

/** The window's own command runner, given by the door for the command it is running. */
export function setActionRunner(next: RunWindowCommand | null): void {
  runner = next;
}

/** The runner the door gave with its latest request, or null before the first. */
export function actionRunner(): RunWindowCommand | null {
  return runner;
}

/** Runs a window command on the card or task under the hat, as a custom word's id does. */
export function runOnTarget(id: string, target: HatTarget): Promise<void> {
  return runCommandOn(
    id,
    target,
    runner ?? (async () => ({ ran: false, message: m.hatsAnswerNoWindow() })),
  );
}

const frameOf = (target: HatTarget): HTMLIFrameElement | null =>
  target.element instanceof HTMLIFrameElement ? target.element : null;

/**
 * Fold and unfold (docs/talon-door.md, "Cursorless's actions as Infinitary's"):
 * the `<details>` section the word sits in closes or opens; otherwise the
 * card's thread folds or opens, only in the word's own direction.
 */
export async function foldAtTarget(open: boolean, target: HatTarget): Promise<void> {
  if (await foldSectionAt(target, open)) return;
  const entry = target.cardId ? CSS.escape(target.cardId) : null;
  if (!entry) throw new Error(m.hatsAnswerNoSection());
  const threadOpen = document.querySelector(`[data-card-thread="${entry}"]`) !== null;
  if (threadOpen !== open) await runOnTarget("cards.thread", target);
}

/**
 * Hover: the label of the hat's own element or of the control it sits in, or
 * its words in full when the window cuts them short, said in the hat status
 * line. A region around the word is not its label, and a word in a card's page
 * has no label the window can read.
 */
export function hoverAtTarget(target: HatTarget): void {
  const element = target.element;
  if (!element || element instanceof HTMLIFrameElement) throw new Error(m.hatsAnswerNoLabel());
  const control = element.closest("button, a, [role=button]") ?? element;
  const cutShort = control.scrollWidth > control.clientWidth;
  const label =
    control.getAttribute("aria-label") ??
    control.getAttribute("title") ??
    (cutShort ? control.textContent?.trim() : undefined);
  if (!label) throw new Error(m.hatsAnswerNoLabel());
  showHatNotice(label.slice(0, 200));
}

/** The card a body frame belongs to when Annotate reaches it, else null. */
export function annotatableCard(frame: HTMLIFrameElement): string | null {
  if (!frame.closest("[data-card-body]")) return null;
  const cardId = frame.closest("[data-stage-entry-id]")?.getAttribute("data-stage-entry-id");
  return cardId && offersPointAt(cardId) ? cardId : null;
}

/** Waits for the note box that belongs to the pick this card's page made, which then takes the caret. */
async function noteBox(
  cardId: string,
  before: object | undefined,
): Promise<HTMLTextAreaElement | null> {
  for (let tries = 0; tries < 30; tries++) {
    const pick = useShellStore.getState().annotationPick;
    // The page's own pick, or the box of the same note that is already open, which the page refocuses itself.
    if (
      pick?.cardId === cardId &&
      (pick !== before || document.activeElement?.localName === "textarea")
    ) {
      const boxes = document.querySelectorAll<HTMLTextAreaElement>(
        ".inf-annotation-popover textarea",
      );
      const box = boxes[boxes.length - 1];
      if (box) return box;
    }
    await new Promise<void>((resume) => setTimeout(resume, 20));
  }
  return null;
}

/**
 * Cursorless's comment is Annotate (the captain's words, Dec 17): the words
 * selected in the card's body open a note box with the caret in it.
 */
export async function annotateFrame(frame: HTMLIFrameElement | null): Promise<HTMLTextAreaElement> {
  const cardId = frame ? annotatableCard(frame) : null;
  const controller = frame ? controllerOf(frame) : null;
  if (!frame || !cardId || !controller) throw new Error(m.hatsAnswerAnnotateUnreachable());
  const before = useShellStore.getState().annotationPick ?? undefined;
  controller.hatsSend()?.({ type: "annotate-selection" });
  const box = await noteBox(cardId, before);
  if (!box) throw new Error(m.hatsAnswerAnnotateNoBox());
  box.focus();
  return box;
}

/**
 * Reference: Point at starts, and `pick` takes the words under the hat in a
 * card's body as its pick. The words are selected after Point at, which clears
 * the page's selection as it turns on; on already, it is not pressed off.
 */
export async function referenceAtTarget(
  target: HatTarget,
  pick: (() => Promise<void>) | undefined,
): Promise<void> {
  const frame = frameOf(target);
  if (!target.cardId || useShellStore.getState().pointAtCard !== target.cardId)
    await runOnTarget("cards.point-at", target);
  if (pick && frame && annotatableCard(frame)) await pick();
}

/** Type deaf: the project of the task under the hat is the only one the window shows. */
export async function projectOfTarget(target: HatTarget): Promise<string | null> {
  return taskKeyIndex.byId(await taskIdOf(target))?.projectId ?? null;
}

/**
 * Scout all: the Tasks panel's find opens, and the words go into its box once
 * the panel's page holds focus there. A panel that takes no words opens empty,
 * and the status line says so.
 */
export async function scoutAll(words: string, target: HatTarget): Promise<void> {
  await runOnTarget("panel:now/find", target);
  if (!words) return;
  for (let tries = 0; tries < 25; tries++) {
    const focused = document.activeElement;
    const controller = focused instanceof HTMLIFrameElement ? controllerOf(focused) : null;
    if (controller) {
      if ((await controller.hatsInsert(words)) === "done") return;
      break;
    }
    await new Promise<void>((resume) => setTimeout(resume, 20));
  }
  showHatNotice(m.hatsAnswerFindEmpty());
}
