import type { BrowserWindow } from "electron";
import { expect, test, vi } from "vitest";
import { controlWindow } from "./windowControls";

vi.mock("electron", () => ({ app: {} }));
vi.mock("../core/platform", () => ({ hostPlatform: () => "darwin" }));

// FORK-1560's approved plan: the Mac window buttons leave and return with the top bar, outside full screen.

/** A Mac window as far as its buttons go: Electron shows them on leaving full screen only if last set visible. */
function macWindow() {
  const listeners = new Map<string, () => void>();
  const seen = { buttons: true, full: false };
  const win = {
    isFullScreen: () => seen.full,
    isDestroyed: () => false,
    isMaximized: () => false,
    setWindowButtonVisibility: (visible: boolean) => {
      seen.buttons = visible;
    },
    on: (name: string, listener: () => void) => listeners.set(name, listener),
    webContents: {
      on: (name: string, listener: () => void) => listeners.set(name, listener),
    },
  };
  return {
    win: win as unknown as BrowserWindow,
    seen,
    emit: (name: string) => listeners.get(name)?.(),
  };
}

test("buttons the page shows again in full screen are there after it", () => {
  const { win, seen, emit } = macWindow();
  controlWindow(win, "hide-buttons");
  expect(seen.buttons).toBe(false);
  seen.full = true;
  controlWindow(win, "show-buttons");
  seen.full = false;
  emit("leave-full-screen");
  expect(seen.buttons).toBe(true);
});

test("bars that leave in full screen take the buttons when it ends", () => {
  const { win, seen, emit } = macWindow();
  seen.full = true;
  controlWindow(win, "hide-buttons");
  expect(seen.buttons).toBe(true);
  seen.full = false;
  emit("leave-full-screen");
  expect(seen.buttons).toBe(false);
});

test("a page that starts over gets its buttons back", () => {
  const { win, seen, emit } = macWindow();
  controlWindow(win, "hide-buttons");
  emit("did-navigate");
  expect(seen.buttons).toBe(true);
});
