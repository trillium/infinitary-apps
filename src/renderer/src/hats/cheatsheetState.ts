import { type CheatsheetPage, DEFAULT_CHEATSHEET_PAGE } from "@shared/cursorlessCheatsheet";
import * as m from "@shared/i18n/messages.generated";
import { useSyncExternalStore } from "react";

/**
 * The Cursorless cheatsheet page's address as the core last pushed it
 * (docs/hats.md, "The cheatsheet"). A row not yet read has no address.
 */
export type CheatsheetPageView = {
  page: CheatsheetPage;
  read: boolean;
  /** Why the row could not be read, in the core's own words; null once a read succeeds. */
  refused: string | null;
};

const UNREAD: CheatsheetPageView = { page: DEFAULT_CHEATSHEET_PAGE, read: false, refused: null };

let current: CheatsheetPageView = UNREAD;
let following = false;
const listeners = new Set<() => void>();

function publish(next: CheatsheetPageView): void {
  current = next;
  for (const listener of listeners) listener();
}

export function applyCheatsheetPage(page: CheatsheetPage): void {
  publish({ page, read: true, refused: null });
}

export function cheatsheetPageView(): CheatsheetPageView {
  follow();
  return current;
}

function follow(): void {
  if (following || typeof window === "undefined" || !window.infinitary) return;
  following = true;
  window.infinitary.settings.onCursorlessCheatsheetPage(applyCheatsheetPage);
  void readCheatsheetPage();
}

function readCheatsheetPage(): Promise<void> {
  if (typeof window === "undefined" || !window.infinitary) return Promise.resolve();
  return window.infinitary.settings
    .getCursorlessCheatsheetPage()
    .then(applyCheatsheetPage)
    .catch((error: unknown) =>
      refuseCheatsheetPage(error instanceof Error ? error.message : String(error)),
    );
}

/** A window started again asks once its first mate answers; only a window already following asks. */
export function rereadCheatsheetPage(): void {
  if (following) void readCheatsheetPage();
}

export function refuseCheatsheetPage(words: string): void {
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

export function useCheatsheetPage(): CheatsheetPageView {
  return useSyncExternalStore(subscribe, cheatsheetPageView, cheatsheetPageView);
}

/** The settings write: the core pushes the saved row back to every window. */
export async function saveCheatsheetPage(next: CheatsheetPage): Promise<CheatsheetPage> {
  const kept = await window.infinitary.settings.setCursorlessCheatsheetPage(next);
  applyCheatsheetPage(kept);
  return kept;
}

/** Why Open Cursorless cheatsheet cannot open the page now, or null; a row not yet read is asked when it runs. */
export function cheatsheetPageRefusal(): string | null {
  const view = cheatsheetPageView();
  if (!view.read) return null;
  return view.page.address === "" ? m.refuseCheatsheetPageUnset() : null;
}

/**
 * Opens the saved cheatsheet page in the browser, as ⌃⌥/ and Talon's
 * "cursorless cheat sheet" do: Cursorless's own page, served over HTTP by the
 * fork's page server, never drawn in the window. It needs nothing of the
 * hats, so it opens with the Cursorless switch off too. The window's open
 * gate still decides which addresses reach the browser.
 */
export async function openCheatsheetPage(): Promise<{ ran: boolean; message: string }> {
  if (!cheatsheetPageView().read) await readCheatsheetPage();
  const view = cheatsheetPageView();
  if (!view.read) return { ran: false, message: view.refused ?? m.refuseCheatsheetPageUnset() };
  const { address } = view.page;
  if (address === "") return { ran: false, message: m.refuseCheatsheetPageUnset() };
  try {
    const opened = await window.infinitary.app.openExternal(address);
    if (opened.ok) return { ran: true, message: address };
    return { ran: false, message: m.refuseCheatsheetPageNotOpened({ address }) };
  } catch (error) {
    return { ran: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/** Talon's request for Cursorless's cheat sheet, VS Code's own id (docs/talon-door.md). */
export const SHOW_CHEATSHEET = "cursorless.showCheatsheet";

/**
 * Talon's "cursorless cheat sheet" through the door: the page opens in the
 * browser and the door answers as for any command that ran, or the words why
 * not, which Talon shows.
 */
export async function answerCheatsheetRequest(): Promise<{ ran: boolean; message: string }> {
  const opened = await openCheatsheetPage();
  // i18n-exempt: Talon's own word for a command that ran, as the door answers every command
  return opened.ran ? { ran: true, message: "Done" } : opened;
}

/** For tests: back to a window that has read nothing and follows nothing yet. */
export function resetCheatsheetPage(): void {
  following = false;
  publish(UNREAD);
}
