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
  /**
   * Why the row could not be read, in the core's own words (a window on
   * another computer whose first mate predates the row says to update it
   * there). Null once a read succeeds.
   */
  refused: string | null;
  showing: boolean;
  /**
   * Whether Cursorless commands type at the cursor in an input box, a row of
   * its own. Null until read, and for good where the home cannot answer it;
   * the engine treats that as on, its default.
   */
  typeAtCursor: boolean | null;
  /** Hat mode: the next keys name a hat. `action` is what the hat will be made to do. */
  taking: null | { action: HatAction; typed: string };
  /** The words a command left for the status line, which hide with their version after a few seconds. */
  notice: null | { words: string; version: number };
};

/**
 * A row not yet read counts as off: the default ships on, but a window must
 * not load the engine or answer Take before it knows the saved row, and a
 * window whose read is refused never learns it.
 */
const UNREAD: HatsView = {
  settings: { ...DEFAULT_HATS, enabled: false },
  read: false,
  refused: null,
  showing: false,
  typeAtCursor: null,
  taking: null,
  notice: null,
};

let current: HatsView = UNREAD;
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
    refused: null,
    showing: !settings.enabled ? false : turnedOn ? settings.showOnStart : current.showing,
    typeAtCursor: current.typeAtCursor,
    taking: settings.enabled ? current.taking : null,
    notice: current.notice,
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

/** Measures the hats now; the overlay registers it while hats show, so a spoken command names the words as they are. */
let rescan: ((hold: boolean) => Promise<void>) | null = null;
let releaseRescans: (() => void) | null = null;

export function followRescan(
  measure: ((hold: boolean) => Promise<void>) | null,
  release: (() => void) | null,
): void {
  rescan = measure;
  releaseRescans = release;
}

/**
 * Starts one round of reading and resolves when that round, the one that
 * follows this call, has landed or its pages are late, so a command's hats and
 * the pages' reads agree. Further rounds wait for `releaseRescans`, so changes
 * that keep coming never keep a command waiting. A call that does not `hold`
 * only measures again and leaves later rounds running.
 */
export function rescanHats(hold = true): Promise<void> {
  return rescan?.(hold) ?? Promise.resolve();
}

/** Whether the overlay is running, so a rescan measures the lines instead of doing nothing. */
export function hatsFollowed(): boolean {
  return rescan !== null;
}

/** Lets the rounds a command held back run, once the command has ended. */
export function releaseRescan(): void {
  releaseRescans?.();
}

/** The text box that had focus when hat mode began: where `bring` writes. */
let returnTo: HTMLTextAreaElement | HTMLInputElement | null = null;

export function hatReturnField(): HTMLTextAreaElement | HTMLInputElement | null {
  return returnTo;
}

/** The card or panel frame that had focus when hat mode began: where `bring` writes when the person was in one of its text boxes. */
let returnFrame: HTMLIFrameElement | null = null;

export function hatReturnFrame(): HTMLIFrameElement | null {
  return returnFrame;
}

export function startTaking(): void {
  if (!hatsActive()) return;
  const focused = document.activeElement;
  returnTo =
    focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement ? focused : null;
  returnFrame = focused?.localName === "iframe" ? (focused as HTMLIFrameElement) : null;
  publish({ ...current, taking: { action: "take", typed: "" } });
}

/**
 * What the hat status line says outside hat mode: the words of a refused
 * command or a hat's label (docs/hats.md, "The status line"). A newer notice
 * replaces the one showing.
 */
let noticeVersion = 0;

export function showHatNotice(words: string): void {
  noticeVersion += 1;
  publish({ ...current, notice: { words, version: noticeVersion } });
}

/** Takes a notice down; given a version, only that notice, so a newer one stays. */
export function clearHatNotice(version?: number): void {
  const shown = current.notice;
  if (!shown || (version !== undefined && shown.version !== version)) return;
  publish({ ...current, notice: null });
}

/** The words the status line shows for a command now, or null. */
export function hatNoticeWords(): string | null {
  return current.notice?.words ?? null;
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
  // The switch is saved apart from the row, and the core pushes the row after every write of it.
  window.infinitary.settings.onHats((settings) => {
    applyHats(settings);
    readTypeAtCursor();
  });
  readHats();
}

/** Asks for the saved row. */
function readHats(): void {
  if (typeof window === "undefined" || !window.infinitary) return;
  void window.infinitary.settings
    .getHats()
    .then((settings) => {
      applyHats(settings);
      readTypeAtCursor();
    })
    .catch((error: unknown) => refuseHats(error instanceof Error ? error.message : String(error)));
}

/** The saved switch arrives. */
export function applyTypeAtCursor(on: boolean): void {
  publish({ ...current, typeAtCursor: on });
}

/** A home that cannot answer leaves the switch unread, which reads as on. */
function readTypeAtCursor(): void {
  void window.infinitary.settings
    .getTypeAtCursor()
    .then(applyTypeAtCursor)
    .catch(() => {});
}

/**
 * A window started again reads the row while its page loads, before its first
 * mate's changes arrive, and that read is refused; it asks again once the first
 * mate answers. Only a window already following the row asks.
 */
export function rereadHats(): void {
  if (following) readHats();
}

/** The read was refused: keep the words so the row and the hats commands can say them. */
export function refuseHats(words: string): void {
  if (current.read) return;
  publish({ ...current, refused: words });
}

export function onHatsChange(listener: () => void): () => void {
  follow();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHats(): HatsView {
  return useSyncExternalStore(onHatsChange, hatsView, hatsView);
}

/** The settings write: the core pushes the saved row back to every window. */
export async function saveHats(next: HatsSettings): Promise<HatsSettings> {
  const kept = await window.infinitary.settings.setHats(next);
  applyHats(kept);
  return kept;
}

/** The switch's write: the core pushes the row back, which reads the switch again. */
export async function saveTypeAtCursor(on: boolean): Promise<boolean> {
  const kept = await window.infinitary.settings.setTypeAtCursor(on);
  applyTypeAtCursor(kept);
  return kept;
}

/** For tests: back to a window that has read nothing and follows nothing yet. */
export function resetHats(): void {
  following = false;
  publish(UNREAD);
}
