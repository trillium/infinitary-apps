import type { Card } from "@shared/cards";
import { type ComputerNames, screenLockWaits } from "@shared/fork_screenLock";
import {
  SCREEN_STEP_PHONE,
  SCREEN_STEP_TASK_BROWSER,
  screenStepQueue,
} from "@shared/fork_screenStep";
import * as m from "@shared/i18n/messages.generated";
import type { TaskBoard } from "@shared/tasks";
import { TERMINAL_HOME_ID } from "@shared/terminalStep";
import { appReadExecutor } from "../plugins/reads/appExecutor";
import { homeCardsOf } from "./predictedCards";
import { visibleCards } from "./stack";
import { type ShellGet, useShellStore } from "./store";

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
/** The first mate's computer by name, as last read. */
let homeName: string | undefined;
/** The names a window on another computer goes by in the computer list, as last read; empty until read, and on the first mate's own window. */
let entryNames: readonly string[] = [];
/** The first mate's computer's names and the listed computers' names, as last read, for the screen lock. */
let homeNames: ComputerNames = [];
let listedNames: readonly ComputerNames[] = [];
let stopBoard: (() => void) | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/**
 * Reads the computer list: the names the screen lock takes as one computer
 * (a listed name, its own name, its id), and on another computer's window
 * that computer's own entry, which the queue ranks first.
 */
function readOwnEntry(): void {
  const thisMac = useShellStore.getState().thisMac;
  const id = thisMac && "deviceId" in thisMac ? thisMac.deviceId : undefined;
  window.infinitary.devices.list().then(
    (devices) => {
      listedNames = devices.map((device) => [
        device.name,
        ...(device.ownName !== undefined ? [device.ownName] : []),
        device.id,
      ]);
      const entry = id === undefined ? undefined : devices.find((device) => device.id === id);
      if (entry) entryNames = [entry.name, ...(entry.ownName !== undefined ? [entry.ownName] : [])];
      // The stack follows the mode's listeners, so this reads the screen lock again with the names.
      notify();
    },
    () => {},
  );
}

/**
 * Reads the computer names the queue ranks by. The window reads them as it
 * starts, so the Screen steps command finds them when it opens the queue and
 * the first card it shows is the right one; opening reads them again.
 */
function readNames(): void {
  window.infinitary.devices.ownName().then(
    (read) => {
      homeName = read.chosen ?? read.name;
      homeNames = [
        ...(read.chosen !== undefined ? [read.chosen] : []),
        read.name,
        TERMINAL_HOME_ID,
      ];
      readOwnEntry();
      if (on) notify();
    },
    () => {},
  );
}

function readBoard(): void {
  if (stopBoard) return;
  readNames();
  stopBoard = appReadExecutor().subscribe(
    "tasks.board",
    { closed: false },
    {
      onValue: (value) => {
        const board = value as TaskBoard;
        const next = new Map(board.tasks.map((task) => [task.id, task.blocks.length]));
        // The board reads again whenever the stack changes, so only a change in the counts re-orders it.
        const same =
          next.size === unblocks.size &&
          [...next].every(([id, count]) => unblocks.get(id) === count);
        unblocks = next;
        if (on && !same) notify();
      },
      onError: () => {},
    },
  );
}

/** The cards the stack shows that carry a screen step, in the order the stack lists them; a project focus's held-back cards are not shown. */
export function markedCards(
  cards: readonly Card[],
  heldBackCardIds: readonly string[] = [],
): Card[] {
  return visibleCards([...cards], heldBackCardIds).filter((card) => card.screenStep !== undefined);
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

/** The steps waiting for their screen in the cards the stack last took; none while Show screen steps is off. */
let waiting: ReadonlySet<string> = new Set();

/**
 * Reads the screen lock (`fork_screenLock.ts`) from the cards the stack
 * takes, before it decides what to hold back, so a step that needs pointer
 * or keys stays off this window's stack while another task's such step at
 * the same screen is open.
 */
export function noteScreenLocks(cards: readonly Card[], showScreenSteps: boolean): void {
  waiting = showScreenSteps
    ? new Set(screenLockWaits(cards, [homeNames, ...listedNames]).keys())
    : new Set();
}

/** Whether the screen lock keeps `card` off the stack until its screen is free. */
export function screenLockHolds(card: Card): boolean {
  return waiting.has(card.id);
}

/** A place in the window's words: the task browser and the phone from the catalog, a computer by its own name. */
export function placeWords(where: string): string {
  return where === SCREEN_STEP_TASK_BROWSER
    ? m.cardScreenStepWhereBrowser()
    : where === SCREEN_STEP_PHONE
      ? m.cardScreenStepWherePhone()
      : where;
}

/** What command search says of a card the screen lock holds back, such as Waits for MacBook's screen; undefined for any other card. */
export function screenLockWords(card: Card): string | undefined {
  return waiting.has(card.id) && card.screenStep
    ? m.shellCardSearchWaitsScreen({ where: placeWords(card.screenStep.where) })
    : undefined;
}

/** The first mate's computer on its own window; elsewhere this window's entry in the computer list. */
function ownNamesNow(): readonly string[] {
  if (useShellStore.getState().thisMac?.role === "home")
    return homeName === undefined ? [] : [homeName];
  return entryNames;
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
    { own: ownNamesNow(), ...(homeName !== undefined ? { home: homeName } : {}) },
  );
  const order = new Map(marked.map((card, index) => [card.id, index]));
  const byId = new Map(cards.map((card) => [card.id, card]));
  return [
    ...marked.flatMap((card) => byId.get(card.id) ?? []),
    ...cards.filter((card) => !order.has(card.id)),
  ];
}

/**
 * The window's stack follows the queue as it turns on and off, and the
 * screen lock as Show screen steps does: it reads the cards the owner listed
 * again, so the held ones are held back or come back and the rest take their
 * queue order. Returns the stop.
 */
export function followScreenSteps(get: ShellGet): () => void {
  readNames();
  // The window's own entry can be read only once the store knows this computer's id.
  const stopThisMac = useShellStore.subscribe((state, before) => {
    if (state.thisMac !== before.thisMac) readOwnEntry();
    // The screen lock's waiting steps come back, or go, as Show screen steps moves, here or in another window.
    if (state.screenSteps !== before.screenSteps) get().applyCards(homeCardsOf(get()));
  });
  const stopMode = screenStepsMode.subscribe(() => get().applyCards(homeCardsOf(get())));
  return () => {
    entryNames = [];
    homeName = undefined;
    homeNames = [];
    listedNames = [];
    stopThisMac();
    stopMode();
  };
}

/** The queue ends by itself once no card carries a screen step. */
export function leaveWhenEmpty(
  cards: readonly Card[],
  heldBackCardIds: readonly string[] = [],
): void {
  if (on && markedCards(cards, heldBackCardIds).length === 0) screenStepsMode.leave();
}
