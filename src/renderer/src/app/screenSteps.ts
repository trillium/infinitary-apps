import type { Card } from "@shared/cards";
import { screenStepQueue } from "@shared/screenStep";
import type { TaskBoard } from "@shared/tasks";
import { appReadExecutor } from "../plugins/reads/appExecutor";
import { visibleCards } from "./stack";
import type { ShellGet } from "./store";

/**
 * The Screen steps queue (docs/keyboard.md, "Screen steps"): while it is on,
 * the stack pages through only the cards marked for the captain's screen, in
 * queue order, and Escape returns to the full stack. It is this window's own
 * view of the stack and is never saved: a restart opens the full stack.
 *
 * The stack reads it as it reads the project focus: unmarked cards are held
 * back (`screenStepsHolds`), and the card list the stack draws is put in
 * queue order (`inQueueOrder`).
 */

let on = false;
/** How many tasks wait on each task, from the board as last read; empty until it is. */
let unblocks: ReadonlyMap<string, number> = new Map();
let stopBoard: (() => void) | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function readBoard(): void {
  if (stopBoard) return;
  stopBoard = appReadExecutor().subscribe(
    "tasks.board",
    { closed: false },
    {
      onValue: (value) => {
        const board = value as TaskBoard;
        unblocks = new Map(board.tasks.map((task) => [task.id, task.blocks.length]));
        if (on) notify();
      },
      onError: () => {},
    },
  );
}

/** The cards on the stack that carry a screen step, in the order the stack lists them. */
export function markedCards(cards: readonly Card[]): Card[] {
  return visibleCards([...cards]).filter((card) => card.screenStep !== undefined);
}

export const screenStepsMode = {
  on: (): boolean => on,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  enter(): void {
    if (on) return;
    on = true;
    readBoard();
    notify();
  },
  leave(): void {
    if (!on) return;
    on = false;
    stopBoard?.();
    stopBoard = null;
    notify();
  },
};

/** Whether the queue keeps `card` off the stack: every card without a screen step, while it is on. */
export function screenStepsHolds(card: Card): boolean {
  return on && card.screenStep === undefined;
}

/**
 * The cards with the marked ones first, in queue order, while the queue is
 * on; the stack lists them as given, so this is the order it pages in.
 */
export function inQueueOrder(cards: Card[]): Card[] {
  if (!on) return cards;
  const marked = screenStepQueue(
    cards.flatMap((card) => (card.screenStep ? [{ ...card, screenStep: card.screenStep }] : [])),
    (taskId) => unblocks.get(taskId) ?? 0,
  );
  const order = new Map(marked.map((card, index) => [card.id, index]));
  const byId = new Map(cards.map((card) => [card.id, card]));
  return [
    ...marked.flatMap((card) => byId.get(card.id) ?? []),
    ...cards.filter((card) => !order.has(card.id)),
  ];
}

/**
 * The window's stack follows the queue as it turns on and off: it reads the
 * cards the owner listed again, so the unmarked ones are held back or come
 * back and the rest take their queue order. Returns the stop.
 */
export function followScreenSteps(get: ShellGet): () => void {
  return screenStepsMode.subscribe(() => get().applyCards(get().ownedCards, "window"));
}

/** The queue ends by itself once no card carries a screen step. */
export function leaveWhenEmpty(cards: readonly Card[]): void {
  if (on && markedCards(cards).length === 0) screenStepsMode.leave();
}
