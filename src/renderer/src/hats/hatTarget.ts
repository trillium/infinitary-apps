import { taskKeysIn } from "@shared/taskKeys";
import type { TaskView } from "@shared/tasks";
import { taskNamed } from "../app/goTo";
import { useShellStore } from "../app/store";
import { cardTaskOf } from "../cards/cardTask";
import type { HatLine } from "./hatTargets";

/** The card and task a spoken command's hat sits on, as far as the window can tell. */
export type HatTarget = {
  /** The card whose words the hat sits in; null when the hat is on the window itself or on a panel. */
  cardId: string | null;
  /**
   * Keys of the form a task key takes that the hat's own words name, the
   * words selected first. Only a key the board knows names a task
   * (`namedTask`), so words like GPT-4 name none.
   */
  keys: string[];
  /** The id of the task of the card the hat sits in, which a task action needs when no key names another. */
  cardTaskId: string | null;
  /** The hat's own element: the control or the frame its words sit in. */
  element: Element | null;
  /** The characters of a card's page the hat sits on, which only that page can act on; null outside a frame. */
  at: HatAt | null;
};

/** Characters `from` to `to` of one line of a card's or panel's page read. */
export type HatAt = { line: HatLine; from: number; to: number };

/** Where the engine's target sits: the element its line is drawn in, that line's words and the words selected. */
export type HatPlace = {
  element: Element | null;
  line: string;
  selected: string;
  at?: HatAt | null;
};

/**
 * What a spoken command acts on (docs/talon-door.md, "Command ids"), read from
 * the hat's own place: the card whose stage entry holds its element, the keys
 * its selected words, its element or its one-key line name, and the card's
 * task. A hat outside a card names no card, so a card command there is
 * refused and a task action acts on a key it can read, never on the card shown.
 */
export function hatTarget(place: HatPlace): HatTarget {
  const state = useShellStore.getState();
  const { element } = place;
  const cardId =
    element?.closest("[data-stage-entry-id]")?.getAttribute("data-stage-entry-id") ?? null;
  const card = cardId ? state.cards.find((one) => one.id === cardId) : undefined;
  const onLine = taskKeysIn(place.line);
  const marked = element?.closest("[data-task-key]")?.getAttribute("data-task-key");
  const keys = [
    ...taskKeysIn(place.selected),
    ...(marked ? taskKeysIn(marked) : []),
    ...(onLine.length === 1 ? onLine : []),
  ];
  return {
    cardId,
    keys: [...new Set(keys)],
    cardTaskId: (card ? cardTaskOf(card)?.id : undefined) ?? null,
    element,
    at: place.at ?? null,
  };
}

/** The recorded task the hat's own words name, or undefined when none of its keys is a task's. */
export async function namedTask(target: HatTarget): Promise<TaskView | undefined> {
  for (const key of target.keys) {
    const task = await taskNamed(key);
    if (task) return task;
  }
  return undefined;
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
