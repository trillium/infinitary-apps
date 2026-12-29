import { SCREEN_STEP_TASK_BROWSER, type ScreenStep } from "./fork_screenStep";

/**
 * The screen lock (docs/card-authoring.md, "One task at a time on a screen"):
 * a step that needs real mouse or keyboard input on a screen (`input:
 * "pointer"`) waits while another task's such step at that screen is open,
 * so the captain is asked about one point-and-click task per screen at a
 * time. A step that needs neither never waits and holds nothing.
 *
 * The lock is read from the open cards each time, never kept: the oldest
 * open pointer step at a place that is not put aside holds it for its task,
 * so its task's other pointer steps there show too, and it passes on when
 * that task's last such card ends or is put aside. A place is a computer
 * whichever of its names the step's `where` gives, in any case, or else the
 * `where` itself; the task browser is each task's own page and has no lock.
 */

/**
 * One computer's names, any of which a step's `where` may give: the name the
 * computer list shows, its own name and its id. The first mate's computer
 * goes by its chosen name, its system's name and the terminal's home id.
 */
export type ComputerNames = readonly string[];

/** A card as the lock reads it. */
export type LockedCard = {
  id: string;
  createdAt: number;
  taskId?: string | undefined;
  minimized?: boolean | undefined;
  ended?: unknown;
  screenStep?: ScreenStep | undefined;
};

/**
 * The screen a step locks, as one key whatever name or case its `where`
 * gives the computer, or undefined for a step that takes no lock.
 */
export function lockedScreen(
  step: ScreenStep | undefined,
  computers: readonly ComputerNames[] = [],
): string | undefined {
  if (step?.input !== "pointer" || step.where === SCREEN_STEP_TASK_BROWSER) return undefined;
  const where = step.where.trim().toLowerCase();
  const computer = computers.findIndex((names) =>
    names.some((name) => name.trim().toLowerCase() === where),
  );
  return computer === -1 ? `where:${where}` : `computer:${computer}`;
}

/** Who holds a screen: a card's task, or a card with no task on its own. */
const holderOf = (card: LockedCard) => card.taskId ?? `card:${card.id}`;

/**
 * Each waiting card's id with the card that holds its screen. A card the
 * captain put aside, an ended card and a card with no pointer step neither
 * hold nor wait; among the rest at one screen the oldest holds it, by
 * `createdAt` and then id so every reader agrees. `computers` names each
 * computer, so steps that call one computer by different names share it.
 */
export function screenLockWaits<Card extends LockedCard>(
  cards: readonly Card[],
  computers: readonly ComputerNames[] = [],
): Map<string, Card> {
  const byScreen = new Map<string, Card[]>();
  for (const card of cards) {
    if (card.minimized || card.ended !== undefined) continue;
    const screen = lockedScreen(card.screenStep, computers);
    if (screen === undefined) continue;
    const at = byScreen.get(screen);
    if (at) at.push(card);
    else byScreen.set(screen, [card]);
  }
  const waits = new Map<string, Card>();
  for (const steps of byScreen.values()) {
    steps.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const [first, ...rest] = steps;
    if (!first) continue;
    const holder = holderOf(first);
    for (const card of rest) if (holderOf(card) !== holder) waits.set(card.id, first);
  }
  return waits;
}
