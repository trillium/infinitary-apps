import { isCardOverlayPage } from "../overlay/overlayPage";
import { isWebViewPage } from "../webView/webViewPage";
import { confirmDailyLock, dailyLocked } from "./dailyLockState";
import { useShellStore } from "./store";

/** Quit, hide, minimize and close stay the system's while the cover shows. */
const SYSTEM_KEYS = new Set(["q", "h", "m", "w"]);

/** A confirmation by key that failed, for the cover to say: this listener draws nothing itself. */
let listener: ((error: unknown) => void) | null = null;

export function followDailyLockFailures(next: (error: unknown) => void): () => void {
  listener = next;
  return () => {
    if (listener === next) listener = null;
  };
}

/**
 * While the cover shows, Return and Space confirm and every other key of the
 * window does nothing (docs/daily-lock.md). Registered before anything else
 * listens, so no shortcut, field or dictation key under the cover hears one.
 */
export function followDailyLockKeys(): () => void {
  const take = (event: KeyboardEvent) => {
    if (!dailyLocked()) return;
    // The notice of a command that stopped is drawn over the cover and keeps its keys (docs/run.md).
    const thisMac = useShellStore.getState().thisMac;
    if (thisMac?.role === "home" && thisMac.command) return;
    // The card overlay floats over another app, so Escape still sends it away.
    if (event.key === "Escape" && isCardOverlayPage()) return;
    event.stopImmediatePropagation();
    const chord = event.metaKey || event.ctrlKey;
    if (chord && SYSTEM_KEYS.has(event.key.toLowerCase())) return;
    // A browser's own shortcuts, such as reload and the address bar, stay the browser's.
    if (chord && isWebViewPage()) return;
    // Also keeps the focused button from clicking a second time for the same key.
    event.preventDefault();
    if (
      event.type === "keydown" &&
      (event.key === "Enter" || event.key === " ") &&
      // A key still held from before the cover came up confirms nothing.
      !event.repeat &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    )
      void confirmDailyLock().catch((error: unknown) => listener?.(error));
  };
  window.addEventListener("keydown", take, true);
  window.addEventListener("keyup", take, true);
  return () => {
    window.removeEventListener("keydown", take, true);
    window.removeEventListener("keyup", take, true);
  };
}
