import { type CardButtonWordsSettings, DEFAULT_CARD_BUTTON_WORDS } from "@shared/cardButtonWords";
import { useSyncExternalStore } from "react";

/**
 * The card button words switch as the core last pushed it. A row not yet read
 * counts as off, so no button is offered to Talon before the saved choice is known.
 */
export type CardButtonWordsView = {
  settings: CardButtonWordsSettings;
  read: boolean;
  /** Why the row could not be read, in the core's own words; null once a read succeeds. */
  refused: string | null;
};

const UNREAD: CardButtonWordsView = {
  settings: { ...DEFAULT_CARD_BUTTON_WORDS, enabled: false },
  read: false,
  refused: null,
};

let current: CardButtonWordsView = UNREAD;
let following = false;
const listeners = new Set<() => void>();

function publish(next: CardButtonWordsView): void {
  current = next;
  for (const listener of listeners) listener();
}

function apply(settings: CardButtonWordsSettings): void {
  publish({ settings, read: true, refused: null });
}

export function cardButtonWordsView(): CardButtonWordsView {
  follow();
  return current;
}

function follow(): void {
  if (following || typeof window === "undefined" || !window.infinitary) return;
  following = true;
  window.infinitary.settings.onCardButtonWords(apply);
  read();
}

function read(): void {
  void window.infinitary.settings
    .getCardButtonWords()
    .then(apply)
    .catch((error: unknown) => {
      if (current.read) return;
      publish({ ...current, refused: error instanceof Error ? error.message : String(error) });
    });
}

/** A window started again asks once its first mate answers; only a window already following asks. */
export function rereadCardButtonWords(): void {
  if (following) read();
}

export function onCardButtonWordsChange(listener: () => void): () => void {
  follow();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCardButtonWords(): CardButtonWordsView {
  return useSyncExternalStore(onCardButtonWordsChange, cardButtonWordsView, cardButtonWordsView);
}

/** The settings write: the core pushes the saved row back to every window. */
export async function saveCardButtonWords(
  next: CardButtonWordsSettings,
): Promise<CardButtonWordsSettings> {
  const kept = await window.infinitary.settings.setCardButtonWords(next);
  apply(kept);
  return kept;
}
