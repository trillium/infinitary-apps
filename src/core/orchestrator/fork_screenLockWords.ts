import { type LockedCard, screenLock } from "@shared/fork_screenLock";
import type { ScreenStepComputers } from "@shared/fork_screenStep";

/**
 * Each open card that waits for its screen (`fork_screenLock.ts`), with the
 * id of the card that holds it, whatever Show screen steps says: the lock
 * the first mate's computer keeps, or one read from age alone where none is
 * kept.
 */
function screenHolds(
  open: Iterable<LockedCard>,
  computers: ScreenStepComputers | undefined,
): ReadonlyMap<string, string> {
  const cards = [...open];
  if (computers?.lock) return computers.lock(cards);
  return new Map([...screenLock(cards).waits].map(([id, holding]) => [id, holding.id]));
}

/**
 * Each open card that waits for its screen, with the id of the card that
 * holds it: none while Show screen steps is off, since the window then holds
 * nothing back.
 */
export function screenWaits(
  open: Iterable<LockedCard>,
  computers: ScreenStepComputers | undefined,
): Map<string, string> {
  if (computers?.lockOn?.() === false) return new Map();
  return new Map(screenHolds(open, computers));
}

/**
 * The cards the views draw, each waiting step marked with the card holding
 * its screen (`ScreenStep.waitsFor`) and every other step without a mark;
 * none is marked while Show screen steps is off, so every window and every
 * notifier reads a mark as a card held back. The lock reads `open`, every
 * open card, so each read of it sees the same cards whichever list it marks.
 */
export function withScreenWaits<Card extends LockedCard>(
  stack: Card[],
  open: Iterable<LockedCard>,
  computers: ScreenStepComputers | undefined,
): Card[] {
  // Read even when no card shows a step or the switch is off, so the lock forgets a screen once its last step ends.
  const read = screenHolds(open, computers);
  const holds = computers?.lockOn?.() === false ? new Map<string, string>() : read;
  if (!stack.some((card) => card.screenStep)) return stack;
  return stack.map((card) => {
    const step = card.screenStep;
    if (!step) return card;
    const holder = holds.get(card.id);
    if (holder === step.waitsFor) return card;
    if (holder !== undefined) return { ...card, screenStep: { ...step, waitsFor: holder } };
    const { waitsFor: _waitsFor, ...rest } = step;
    return { ...card, screenStep: rest };
  });
}

/**
 * What a card's author is told when its step waits for its screen: the card
 * that holds the screen and when this one reaches the captain, or nothing
 * for a card that does not wait.
 */
export function screenWaitWords(
  open: Iterable<LockedCard>,
  cardId: string,
  computers: ScreenStepComputers | undefined,
): string {
  const cards = [...open];
  const holder = screenWaits(cards, computers).get(cardId);
  const step = cards.find((card) => card.id === cardId)?.screenStep;
  if (!holder || !step) return "";
  // i18n-exempt: served to the model, which stays English
  return ` This card waits for ${step.where}'s screen: another task holds it with a step there that needs pointer or keys (card ${holder}), so the captain's window shows this card once that task's such steps there end or are put aside. Touch nothing on that screen until the captain's go on this card.`;
}
