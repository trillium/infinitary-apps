import { DEFAULT_LINE_ENDERS, type LineEnderSettings } from "@shared/lineEnders";
import { useSyncExternalStore } from "react";

/**
 * The line enders row as the core last pushed it (docs/composer.md, "Line
 * enders"). A row not yet read counts as off, so nothing sends before the
 * window knows the captain's choice.
 */
export type LineEndersView = {
  settings: LineEnderSettings;
  read: boolean;
  /** Why the row could not be read, in the core's own words; null once a read succeeds. */
  refused: string | null;
};

const UNREAD: LineEndersView = {
  settings: { ...DEFAULT_LINE_ENDERS, enabled: false },
  read: false,
  refused: null,
};

let current: LineEndersView = UNREAD;
let following = false;
const listeners = new Set<() => void>();

function publish(next: LineEndersView): void {
  current = next;
  for (const listener of listeners) listener();
}

export function applyLineEnders(settings: LineEnderSettings): void {
  publish({ settings, read: true, refused: null });
}

export function lineEndersView(): LineEndersView {
  follow();
  return current;
}

/** The core's settings, or none where the page is drawn with no core behind it. */
function coreSettings() {
  return typeof window === "undefined" ? undefined : window.infinitary?.settings;
}

function follow(): void {
  const settings = coreSettings();
  if (following || !settings) return;
  following = true;
  settings.onLineEnders(applyLineEnders);
  readLineEnders();
}

function readLineEnders(): void {
  void coreSettings()
    ?.getLineEnders()
    .then(applyLineEnders)
    .catch((error: unknown) => {
      if (current.read) return;
      publish({ ...current, refused: error instanceof Error ? error.message : String(error) });
    });
}

/** A window started again asks once its first mate answers; only a window already following asks. */
export function rereadLineEnders(): void {
  if (following) readLineEnders();
}

function subscribe(listener: () => void): () => void {
  follow();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLineEnders(): LineEndersView {
  return useSyncExternalStore(subscribe, lineEndersView, lineEndersView);
}

/** The settings write: the core pushes the saved row back to every window. */
export async function saveLineEnders(next: LineEnderSettings): Promise<LineEnderSettings> {
  const kept = await window.infinitary.settings.setLineEnders(next);
  applyLineEnders(kept);
  return kept;
}
