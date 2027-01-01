import { type CursorlessEngineSettings, DEFAULT_CURSORLESS_ENGINE } from "@shared/cursorlessEngine";
import { useSyncExternalStore } from "react";

/**
 * Cursorless's word separators as the core last pushed them
 * (docs/hats.md, "The setting"). A row not yet read is VS Code's defaults,
 * which the engine reads anyway, so hats draw before the read lands and the
 * overlay places them again once it does.
 */
export type CursorlessEngineView = {
  settings: CursorlessEngineSettings;
  read: boolean;
  /** Why the row could not be read, in the core's own words; null once a read succeeds. */
  refused: string | null;
};

const UNREAD: CursorlessEngineView = {
  settings: DEFAULT_CURSORLESS_ENGINE,
  read: false,
  refused: null,
};

let current: CursorlessEngineView = UNREAD;
let following = false;
const listeners = new Set<() => void>();

function publish(next: CursorlessEngineView): void {
  current = next;
  for (const listener of listeners) listener();
}

export function applyCursorlessEngine(settings: CursorlessEngineSettings): void {
  publish({ settings, read: true, refused: null });
}

export function cursorlessEngineView(): CursorlessEngineView {
  follow();
  return current;
}

function follow(): void {
  if (following || typeof window === "undefined" || !window.infinitary) return;
  following = true;
  window.infinitary.settings.onCursorlessEngine(applyCursorlessEngine);
  readCursorlessEngine();
}

function readCursorlessEngine(): void {
  if (typeof window === "undefined" || !window.infinitary) return;
  void window.infinitary.settings
    .getCursorlessEngine()
    .then(applyCursorlessEngine)
    .catch((error: unknown) =>
      refuseCursorlessEngine(error instanceof Error ? error.message : String(error)),
    );
}

/** A window started again asks once its first mate answers; only a window already following asks. */
export function rereadCursorlessEngine(): void {
  if (following) readCursorlessEngine();
}

export function refuseCursorlessEngine(words: string): void {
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

export function useCursorlessEngine(): CursorlessEngineView {
  return useSyncExternalStore(subscribe, cursorlessEngineView, cursorlessEngineView);
}

/** The settings write: the core pushes the saved row back to every window. */
export async function saveCursorlessEngine(
  next: CursorlessEngineSettings,
): Promise<CursorlessEngineSettings> {
  const kept = await window.infinitary.settings.setCursorlessEngine(next);
  applyCursorlessEngine(kept);
  return kept;
}
