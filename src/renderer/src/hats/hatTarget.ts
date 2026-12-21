import { cardTaskOf } from "../cards/cardTask";
import { shownEntry } from "../app/stack";
import { useShellStore } from "../app/store";

/** The card and task a spoken command's hat sits on, as far as the window can tell. */
export type HatTarget = {
  /** The card whose words the hat sits in; the shown card when the hat is on the window itself. */
  cardId: string | null;
  /** The task the hat sits on: a task key's own words, else the task the card is about. */
  taskKey: string | null;
  /** The card's task, by its id, which a task action needs. */
  taskId: string | null;
};

/** The element the running command's target selection sits in: the selected words' own, else what holds focus. */
export function targetElement(): Element | null {
  const selection = window.getSelection();
  if (selection && !selection.isCollapsed && selection.anchorNode) {
    const node = selection.anchorNode;
    return node instanceof Element ? node : node.parentElement;
  }
  return document.activeElement;
}

/**
 * What a spoken command acts on (docs/talon-door.md, "Command ids"): the
 * card in whose stage entry the hat's words sit, otherwise the shown one, and
 * the task a task key in the hat's own words names, otherwise the card's.
 */
export function hatTarget(element: Element | null = targetElement()): HatTarget {
  const state = useShellStore.getState();
  const entryId = element?.closest("[data-stage-entry-id]")?.getAttribute("data-stage-entry-id");
  const cardId = entryId ?? shownEntry(state)?.id ?? null;
  const card = cardId ? state.cards.find((one) => one.id === cardId) : undefined;
  const task = card ? cardTaskOf(card) : undefined;
  const named = element?.closest("[data-task-key]")?.getAttribute("data-task-key") ?? null;
  return { cardId, taskKey: named ?? task?.key ?? null, taskId: named ? null : (task?.id ?? null) };
}
