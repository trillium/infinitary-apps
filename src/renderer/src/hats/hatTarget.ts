import { useShellStore } from "../app/store";
import { cardTaskOf } from "../cards/cardTask";

/** The card and task a spoken command's hat sits on, as far as the window can tell. */
export type HatTarget = {
  /** The card whose words the hat sits in; null when the hat is on the window itself or on a panel. */
  cardId: string | null;
  /** The task the hat sits on: a task key in its own words or line, else the task of the card it sits in. */
  taskKey: string | null;
  /** The card's task, by its id, which a task action needs when no key was named. */
  taskId: string | null;
  /** The hat's own element: the control or the frame its words sit in. */
  element: Element | null;
};

/** Where the engine's target sits: the element its line is drawn in, that line's words and the words selected. */
export type HatPlace = { element: Element | null; line: string; selected: string };

const TASK_KEY = /\b[A-Za-z][A-Za-z0-9]*-\d+\b/g;

function keysIn(words: string): string[] {
  return [...new Set(words.match(TASK_KEY) ?? [])];
}

/**
 * What a spoken command acts on (docs/talon-door.md, "Command ids"), read from
 * the hat's own place: the card whose stage entry holds its element, and the
 * task a key in the selected words names, else the one key its line holds,
 * else the card's task. A hat outside a card names no card, so a task action
 * there acts on a key it can read or is refused, never on the card shown.
 */
export function hatTarget(place: HatPlace): HatTarget {
  const state = useShellStore.getState();
  const { element } = place;
  const cardId =
    element?.closest("[data-stage-entry-id]")?.getAttribute("data-stage-entry-id") ?? null;
  const card = cardId ? state.cards.find((one) => one.id === cardId) : undefined;
  const task = card ? cardTaskOf(card) : undefined;
  const onLine = keysIn(place.line);
  const named =
    keysIn(place.selected)[0] ??
    element?.closest("[data-task-key]")?.getAttribute("data-task-key") ??
    (onLine.length === 1 ? onLine[0] : undefined);
  return {
    cardId,
    taskKey: named ?? task?.key ?? null,
    taskId: named ? null : (task?.id ?? null),
    element,
  };
}

/** The place of whatever holds focus, for a command that names no editor line. */
export function focusedPlace(): HatPlace {
  const selection = window.getSelection();
  const node = selection && !selection.isCollapsed ? selection.anchorNode : null;
  const element = node
    ? node instanceof Element
      ? node
      : node.parentElement
    : document.activeElement;
  return { element, line: "", selected: "" };
}
