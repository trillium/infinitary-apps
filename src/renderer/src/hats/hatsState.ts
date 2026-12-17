import { DEFAULT_HATS, type HatAction, type HatsSettings } from "@shared/hats";
import { useSyncExternalStore } from "react";
import { isWebViewPage } from "../webView/webViewPage";

/**
 * The Cursorless switch and its rows as the core last pushed them, whether
 * hats are showing, and where hat mode stands (docs/hats.md). Hats draw only
 * while the switch is on and showing is on: hiding leaves Cursorless on, as
 * VS Code's `cursorless.toggleDecorations` does.
 */
export type HatsView = {
  settings: HatsSettings;
  /** The saved row has been read, so `showOnStart` has been applied once. */
  read: boolean;
  showing: boolean;
  /** Hat mode: the next keys name a hat. `action` is what the hat will be made to do. */
  taking: null | { action: HatAction; typed: string };
};

let current: HatsView = { settings: DEFAULT_HATS, read: false, showing: false, taking: null };
let following = false;
const listeners = new Set<() => void>();

/**
 * Hat mode takes every key through the main process's key recording, which
 * runs before any page or frame hears one and before the preset window keys:
 * a card's frame or a Vim ⌃P never sees a hat's keys (docs/hats.md).
 */
function publish(next: HatsView): void {
  const was = current.taking !== null;
  const is = next.taking !== null;
  current = next;
  if (was !== is) window.infinitary?.keyboard.record(is).catch(() => {});
  for (const listener of listeners) listener();
}

/** The saved row arrives; switching Cursorless on also sets whether hats show. */
export function applyHats(settings: HatsSettings): void {
  // Turning Cursorless on starts as `showOnStart` says, as VS Code does at launch.
  const turnedOn = settings.enabled && !(current.read && current.settings.enabled);
  publish({
    settings,
    read: true,
    showing: !settings.enabled ? false : turnedOn ? settings.showOnStart : current.showing,
    taking: settings.enabled ? current.taking : null,
  });
}

/** Cursorless's `toggleDecorations`: true shows, false hides, nothing flips. */
export function toggleHats(show?: boolean): void {
  if (!current.settings.enabled) return;
  const showing = show ?? !current.showing;
  publish({ ...current, showing, taking: showing ? current.taking : null });
}

/**
 * No hat is drawn in a browser's web-view page: its keys are not recorded
 * there, so no hat could be named and Escape could not leave hat mode.
 */
export function hatsActive(view: HatsView = current): boolean {
  return view.settings.enabled && view.showing && !isWebViewPage();
}

/** The text box that had focus when hat mode began: where `bring` writes. */
let returnTo: HTMLTextAreaElement | HTMLInputElement | null = null;

export function hatReturnField(): HTMLTextAreaElement | HTMLInputElement | null {
  return returnTo;
}

export function startTaking(): void {
  if (!hatsActive()) return;
  const focused = document.activeElement;
  returnTo =
    focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement ? focused : null;
  publish({ ...current, taking: { action: "take", typed: "" } });
}

export function setTaking(taking: HatsView["taking"]): void {
  publish({ ...current, taking });
}

export function hatsView(): HatsView {
  follow();
  return current;
}

function follow(): void {
  if (following || typeof window === "undefined" || !window.infinitary) return;
  following = true;
  window.infinitary.settings.onHats(applyHats);
  void window.infinitary.settings
    .getHats()
    .then(applyHats)
    .catch(() => {});
}

function subscribe(listener: () => void): () => void {
  follow();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHats(): HatsView {
  return useSyncExternalStore(subscribe, hatsView, hatsView);
}

/** The settings write: the core pushes the saved row back to every window. */
export async function saveHats(next: HatsSettings): Promise<void> {
  applyHats(await window.infinitary.settings.setHats(next));
}

/** For tests: back to a window that has read nothing. */
export function resetHats(): void {
  publish({ settings: DEFAULT_HATS, read: false, showing: false, taking: null });
}
