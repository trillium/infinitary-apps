import type { Card } from "@shared/cards";
import { screenLockWaits } from "@shared/fork_screenLock";

/**
 * What a card's author is told when its step waits for its screen
 * (`fork_screenLock.ts`): the card that holds the screen and when this one
 * reaches the captain, or nothing for a card that does not wait. The
 * window holds it back only while Show screen steps is on, so with it off
 * the author hears nothing.
 */
export function screenWaitWords(open: Iterable<Card>, cardId: string, lockOn: boolean): string {
  if (!lockOn) return "";
  const cards = [...open];
  const holder = screenLockWaits(cards).get(cardId);
  const step = cards.find((card) => card.id === cardId)?.screenStep;
  if (!holder || !step) return "";
  // i18n-exempt: served to the model, which stays English
  return ` This card waits for ${step.where}'s screen: another task's step there needs pointer or keys and went up first (card ${holder.id}), so the captain's window shows this card once that one ends or is put aside. Touch nothing on that screen until the captain's go on this card.`;
}
