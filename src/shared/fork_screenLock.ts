import { SCREEN_STEP_TASK_BROWSER, type ScreenStep } from "./fork_screenStep";

/**
 * The screen lock (docs/card-authoring.md, "One task at a time on a screen"):
 * a step that needs real mouse or keyboard input on a screen (`input:
 * "pointer"`) waits while another task's such step at that screen is open,
 * so the captain is asked about one point-and-click task per screen at a
 * time. A step that needs neither never waits and holds nothing.
 *
 * The task that holds a screen keeps it while any of its pointer steps there
 * is open and not put aside, so its next card there never leaves the stack
 * for another task's older one; it passes on when that task's last such card
 * ends or is put aside, to the task of the oldest one left. The first mate's
 * computer remembers who holds each screen between reads (`ScreenHolders`);
 * a read that remembers none, as after a restart, takes the oldest. A place
 * is a computer whichever of its names the step's `where` gives, in any
 * case, or else the `where` itself; the task browser is each task's own page
 * and has no lock.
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

const folded = (name: string) => name.trim().toLowerCase();

/**
 * The screen a step locks, as one key whatever name or case its `where`
 * gives the computer, or undefined for a step that takes no lock. The key
 * holds every name of the computer, so it stays the same as the list grows;
 * renaming a computer makes it a new screen, which the lock reads from age.
 */
export function lockedScreen(
  step: ScreenStep | undefined,
  computers: readonly ComputerNames[] = [],
): string | undefined {
  if (step?.input !== "pointer" || step.where === SCREEN_STEP_TASK_BROWSER) return undefined;
  const where = folded(step.where);
  const computer = computers.find((names) => names.some((name) => folded(name) === where));
  return computer === undefined
    ? `where:${where}`
    : `computer:${JSON.stringify(computer.map(folded))}`;
}

/** Who holds a screen: a card's task, or a card with no task on its own. */
const holderOf = (card: LockedCard) => card.taskId ?? `card:${card.id}`;

/** Who holds each screen, by `lockedScreen`'s key: what the lock remembers from one read to the next. */
export type ScreenHolders = ReadonlyMap<string, string>;

export type ScreenLock<Card> = {
  /** Each waiting card's id with the card that holds its screen: the holder's oldest pointer step there. */
  waits: Map<string, Card>;
  /** Who holds each screen after this read, for the next one; a screen with no pointer step left is free. */
  holders: Map<string, string>;
};

/**
 * Reads the lock over the open cards. A card the captain put aside, an ended
 * card and a card with no pointer step neither hold nor wait. At each screen
 * the holder `holders` names keeps it while it has a step left there;
 * otherwise the oldest step's task takes it, by `createdAt` and then id so
 * every reader agrees. `computers` names each computer, so steps that call
 * one computer by different names share it.
 */
export function screenLock<Card extends LockedCard>(
  cards: readonly Card[],
  computers: readonly ComputerNames[] = [],
  holders: ScreenHolders = new Map(),
): ScreenLock<Card> {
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
  const next = new Map<string, string>();
  for (const [screen, steps] of byScreen) {
    steps.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const kept = holders.get(screen);
    const holding =
      (kept !== undefined ? steps.find((card) => holderOf(card) === kept) : undefined) ?? steps[0];
    if (!holding) continue;
    const holder = holderOf(holding);
    next.set(screen, holder);
    for (const card of steps) if (holderOf(card) !== holder) waits.set(card.id, holding);
  }
  return { waits, holders: next };
}
