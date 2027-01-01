import { type BareHatSettings, DEFAULT_BARE_HAT } from "@shared/fork_bareHatClick";
import { useSyncExternalStore } from "react";
import { typingTarget } from "../app/notTypingKeys";
import { frameTyping } from "../app/typingMarkState";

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
export async function saveBareHat(next: BareHatSettings): Promise<void> {
  applyBareHat(await window.infinitary.settings.setCursorlessBareHat(next));
}

/**
 * Whether the caret is where typed letters go: a text field, a browser page, or
 * a card's or panel's frame that has not said its caret is outside a text
 * field. Talon's rule for a hat said alone is off while it holds
 * (`talon-state.json`'s `typing`), and the door answers type by the same test.
 */
export function caretInTextField(active: Element | null): boolean {
  return (
    active !== null &&
    (typingTarget(active) ||
      (active instanceof HTMLIFrameElement && frameTyping(active) !== false) ||
      active.closest("[data-browser-page]") !== null)
  );
}
