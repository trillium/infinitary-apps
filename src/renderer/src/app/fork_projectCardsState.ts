import { DEFAULT_PROJECT_CARDS, type ProjectCardsSettings } from "@shared/fork_projectCards";
import { useSyncExternalStore } from "react";

/**
 * The Project cards switch as the core last pushed it (docs/fork_project-cards.md).
 * A row not yet read counts as off, so the Projects panel is not registered
 * before the window knows the saved choice.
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

function apply(settings: ProjectCardsSettings): void {
  publish({ settings, read: true, refused: null });
}

function read(): void {
  void window.infinitary.settings
    .getProjectCards()
    .then(apply)
    .catch((error: unknown) => {
      if (current.read) return;
      publish({ ...current, refused: error instanceof Error ? error.message : String(error) });
    });
}

function follow(): void {
  if (following || typeof window === "undefined" || !window.infinitary) return;
  following = true;
  window.infinitary.settings.onProjectCards(apply);
  read();
}

export function projectCardsView(): ProjectCardsView {
  follow();
  return current;
}

/** A window started again asks once its first mate answers; only a window already following asks. */
export function rereadProjectCards(): void {
  if (following) read();
}

/** Calls `listener` after each change to the row; returns the stop function. */
export function onProjectCardsChange(listener: () => void): () => void {
  follow();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useProjectCards(): ProjectCardsView {
  return useSyncExternalStore(onProjectCardsChange, projectCardsView, projectCardsView);
}

/** The settings write: the core pushes the saved row back to every window. */
export async function saveProjectCards(next: ProjectCardsSettings): Promise<void> {
  apply(await window.infinitary.settings.setProjectCards(next));
}
