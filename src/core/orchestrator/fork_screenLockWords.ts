import { type LockedCard, screenLockWaits } from "@shared/fork_screenLock";
import type { ScreenStepComputers } from "@shared/fork_screenStep";

/**
 * Each open card that waits for its screen (`fork_screenLock.ts`), with the
 * id of the card that holds it: none while Show screen steps is off, since
 * the window then holds nothing back. The computers' names make one
 * computer one screen whatever a step calls it.
 */
export function screenWaits(
  open: Iterable<LockedCard>,
  computers: ScreenStepComputers | undefined,
): Map<string, string> {
  if (computers?.lockOn?.() === false) return new Map();
  return new Map(
    [...screenLockWaits([...open], computers?.names?.() ?? [])].map(([id, holder]) => [
      id,
      holder.id,
    ]),
  );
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
  return ` This card waits for ${step.where}'s screen: another task's step there needs pointer or keys and went up first (card ${holder}), so the captain's window shows this card once that one ends or is put aside. Touch nothing on that screen until the captain's go on this card.`;
}
