import { type CheatsheetSettings, DEFAULT_CHEATSHEET } from "@shared/cursorlessCheatsheet";
import { useSyncExternalStore } from "react";

/**
 * The Cheatsheet panel switch as the core last pushed it (docs/hats.md, "The
 * cheatsheet"). Like the hats row, a row not yet read counts as off, so the
 * panel is not registered before the window knows the saved choice.
 */
export type CheatsheetView = {
  settings: CheatsheetSettings;
  read: boolean;
  /** Why the row could not be read, in the core's own words; null once a read succeeds. */
  refused: string | null;
};

const UNREAD: CheatsheetView = {
  settings: { ...DEFAULT_CHEATSHEET, enabled: false },
  read: false,
  refused: null,
};

let current: CheatsheetView = UNREAD;
let following = false;
const listeners = new Set<() => void>();

function publish(next: CheatsheetView): void {
  current = next;
  for (const listener of listeners) listener();
}

export function applyCheatsheet(settings: CheatsheetSettings): void {
  publish({ settings, read: true, refused: null });
}

export function cheatsheetView(): CheatsheetView {
  follow();
  return current;
}

function follow(): void {
  if (following || typeof window === "undefined" || !window.infinitary) return;
  following = true;
  window.infinitary.settings.onCursorlessCheatsheet(applyCheatsheet);
  readCheatsheet();
}

function readCheatsheet(): void {
  if (typeof window === "undefined" || !window.infinitary) return;
  void window.infinitary.settings
    .getCursorlessCheatsheet()
    .then(applyCheatsheet)
    .catch((error: unknown) =>
      refuseCheatsheet(error instanceof Error ? error.message : String(error)),
    );
}

/** A window started again asks once its first mate answers; only a window already following asks. */
export function rereadCheatsheet(): void {
  if (following) readCheatsheet();
}

export function refuseCheatsheet(words: string): void {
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
export function onCheatsheetChange(listener: () => void): () => void {
  return subscribe(listener);
}

export function useCheatsheet(): CheatsheetView {
  return useSyncExternalStore(subscribe, cheatsheetView, cheatsheetView);
}

/** The settings write: the core pushes the saved row back to every window. */
export async function saveCheatsheet(next: CheatsheetSettings): Promise<void> {
  applyCheatsheet(await window.infinitary.settings.setCursorlessCheatsheet(next));
}

/** For tests: back to a window that has read nothing and follows nothing yet. */
export function resetCheatsheet(): void {
  following = false;
  publish(UNREAD);
}
