import { DEFAULT_PROJECT_CARDS, type ProjectCardsSettings } from "@shared/projectCards";
import { useSyncExternalStore } from "react";

/**
 * The Project cards switch as the core last pushed it (docs/project-cards.md).
 * A row not yet read counts as off, so the panel is not registered before the
 * window knows the saved choice.
 */
export type ProjectCardsView = {
  settings: ProjectCardsSettings;
  read: boolean;
  /** Why the row could not be read, in the core's own words; null once a read succeeds. */
  refused: string | null;
};

const UNREAD: ProjectCardsView = {
  settings: { ...DEFAULT_PROJECT_CARDS, enabled: false },
  read: false,
  refused: null,
};

let current: ProjectCardsView = UNREAD;
let following = false;
const listeners = new Set<() => void>();

function publish(next: ProjectCardsView): void {
  current = next;
  for (const listener of listeners) listener();
}

export function applyProjectCards(settings: ProjectCardsSettings): void {
  publish({ settings, read: true, refused: null });
}

export function projectCardsView(): ProjectCardsView {
  follow();
  return current;
}

function follow(): void {
  if (following || typeof window === "undefined" || !window.infinitary) return;
  following = true;
  window.infinitary.settings.onProjectCards(applyProjectCards);
  readProjectCards();
}

function readProjectCards(): void {
  if (typeof window === "undefined" || !window.infinitary) return;
  void window.infinitary.settings
    .getProjectCards()
    .then(applyProjectCards)
    .catch((error: unknown) =>
      refuseProjectCards(error instanceof Error ? error.message : String(error)),
    );
}

/** A window started again asks once its first mate answers; only a window already following asks. */
export function rereadProjectCards(): void {
  if (following) readProjectCards();
}

export function refuseProjectCards(words: string): void {
  if (current.read) return;
  publish({ ...current, refused: words });
}

function subscribe(listener: () => void): () => void {
  follow();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Calls `listener` after each change to the row; returns the stop function. */
export function onProjectCardsChange(listener: () => void): () => void {
  return subscribe(listener);
}

export function useProjectCards(): ProjectCardsView {
  return useSyncExternalStore(subscribe, projectCardsView, projectCardsView);
}

/** The settings write: the core pushes the saved row back to every window. */
export async function saveProjectCards(next: ProjectCardsSettings): Promise<void> {
  applyProjectCards(await window.infinitary.settings.setProjectCards(next));
}

/** For tests: back to a window that has read nothing and follows nothing yet. */
export function resetProjectCards(): void {
  following = false;
  publish(UNREAD);
}
