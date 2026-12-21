import { controllerOf } from "../plugins/frames/frameFocus";
import { showHatNotice } from "./hatsState";
import { hatTarget, targetElement } from "./hatTarget";
import { type RunWindowCommand, runCommandOn } from "./uiActionRun";

// i18n-exempt: the answers of a Talon command, read where Talon prints them and in the hat status line
export const ANNOTATE_UNREACHABLE =
  // i18n-exempt: the answers of a Talon command, read where Talon prints them and in the hat status line
  "Annotate reaches the words in a card's body, and that text is not in one";
// i18n-exempt: the answers of a Talon command, read where Talon prints them and in the hat status line
export const NO_LABEL = "That word has no label to show";
// i18n-exempt: the answers of a Talon command, read where Talon prints them and in the hat status line
export const PICK_A_PART = "Pick the part of the card to annotate";

// i18n-exempt: the answers of a Talon command, read where Talon prints them and in the hat status line
const NO_WINDOW = "No window to run it in";

let runner: RunWindowCommand | null = null;

/** The window's own command runner, given by the door for the command it is running. */
export function setActionRunner(next: RunWindowCommand | null): void {
  runner = next;
}

/** Runs a window command on the card or task under the hat, as a custom word's id does. */
export function runOnTarget(id: string): Promise<void> {
  return runCommandOn(
    id,
    hatTarget(),
    runner ?? (async () => ({ ran: false, message: NO_WINDOW })),
  );
}

/**
 * Fold and unfold (docs/talon-door.md, "Cursorless's actions as Infinitary's"):
 * the `<details>` section the word sits in closes or opens, otherwise the
 * card's thread folds or opens, as `cards.thread` does.
 */
export async function foldAtTarget(open: boolean): Promise<void> {
  const section = targetElement()?.closest("details");
  if (section) {
    section.open = open;
    return;
  }
  await runOnTarget("cards.thread");
}

/** Hover: the label of the control or word under the hat, said in the hat status line. */
export function hoverAtTarget(): void {
  const element = targetElement();
  const labelled = element?.closest("[aria-label], [title]");
  const label =
    labelled?.getAttribute("aria-label") ??
    labelled?.getAttribute("title") ??
    element?.closest("button, a")?.textContent?.trim();
  if (!label) throw new Error(NO_LABEL);
  showHatNotice(label.slice(0, 200));
}

/** The card a body frame belongs to when Annotate reaches it, else null. */
export function annotatableCard(frame: HTMLIFrameElement): string | null {
  if (!frame.closest("[data-card-body]")) return null;
  const cardId = frame.closest("[data-stage-entry-id]")?.getAttribute("data-stage-entry-id");
  // The card's Point at button is drawn only where Annotate reaches its body; the frame's own
  // controller still refuses when the page takes no annotation.
  const offered = cardId
    ? document.querySelector(`[data-card-point-at="${CSS.escape(cardId)}"]:not(:disabled)`)
    : null;
  return cardId && offered ? cardId : null;
}

/** Waits for the note box Annotate opened, which takes the caret once the card's page has answered. */
async function noteBox(): Promise<HTMLTextAreaElement | null> {
  for (let tries = 0; tries < 30; tries++) {
    const box = document.querySelector<HTMLTextAreaElement>(".inf-annotation-popover textarea");
    if (box) return box;
    await new Promise<void>((resume) => setTimeout(resume, 20));
  }
  return null;
}

/**
 * Cursorless's comment is Annotate (the captain's words, Dec 17): the words
 * selected in the card's body open a note box with the caret in it. A target
 * across the card's lines points at the card instead, to pick its part.
 */
export async function annotateFrame(frame: HTMLIFrameElement | null): Promise<HTMLTextAreaElement> {
  const cardId = frame ? annotatableCard(frame) : null;
  const controller = frame ? controllerOf(frame) : null;
  if (!frame || !cardId || !controller) throw new Error(ANNOTATE_UNREACHABLE);
  controller.hatsSend()?.({ type: "annotate-selection" });
  const box = await noteBox();
  if (!box) throw new Error(ANNOTATE_UNREACHABLE);
  box.focus();
  return box;
}

/** The whole card as the target: Point at starts on it, to pick which part the note is on. */
export async function annotateWholeCard(frame: HTMLIFrameElement): Promise<void> {
  if (!annotatableCard(frame)) throw new Error(ANNOTATE_UNREACHABLE);
  await runOnTarget("cards.point-at");
  showHatNotice(PICK_A_PART);
}
