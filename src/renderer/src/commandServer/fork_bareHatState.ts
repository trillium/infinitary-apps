import { type BareHatSettings, DEFAULT_BARE_HAT } from "@shared/fork_bareHatClick";
import { useSyncExternalStore } from "react";

/**
 * The bare hat click switch as the core last pushed it. A row not yet read
 * counts as off, so no hat is clicked before the saved choice is known.
 */
export type BareHatView = {
  settings: BareHatSettings;
  read: boolean;
  /** Why the row could not be read, in the core's own words; null once a read succeeds. */
  refused: string | null;
};

const UNREAD: BareHatView = {
  settings: { ...DEFAULT_BARE_HAT, enabled: false },
  read: false,
  refused: null,
};

let current: BareHatView = UNREAD;
let following = false;
const listeners = new Set<() => void>();

function publish(next: BareHatView): void {
  current = next;
  for (const listener of listeners) listener();
}

/** The saved switch arrives. */
export function applyBareHat(settings: BareHatSettings): void {
  publish({ settings, read: true, refused: null });
}

export function bareHatView(): BareHatView {
  follow();
  return current;
}

function follow(): void {
  if (following || typeof window === "undefined" || !window.infinitary) return;
  following = true;
  window.infinitary.settings.onCursorlessBareHat(applyBareHat);
  read();
}

function read(): void {
  void window.infinitary.settings
    .getCursorlessBareHat()
    .then(applyBareHat)
    .catch((error: unknown) => {
      if (current.read) return;
      publish({ ...current, refused: error instanceof Error ? error.message : String(error) });
    });
}

/** A window started again asks once its first mate answers; only a window already following asks. */
export function rereadBareHat(): void {
  if (following) read();
}

export function onBareHatChange(listener: () => void): () => void {
  follow();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useBareHat(): BareHatView {
  return useSyncExternalStore(onBareHatChange, bareHatView, bareHatView);
}

/** The settings write: the core pushes the saved row back to every window. */
export async function saveBareHat(next: BareHatSettings): Promise<BareHatSettings> {
  const kept = await window.infinitary.settings.setCursorlessBareHat(next);
  applyBareHat(kept);
  return kept;
}
