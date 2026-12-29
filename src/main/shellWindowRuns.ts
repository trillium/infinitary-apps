import { windowPages } from "./fork_windowPages";
import { controlWindow } from "./windowControls";
import { WindowRuns } from "./windowRuns";
import { openMainWindows } from "./windows";

/** The main window an ask goes to: the focused one, else the first. */
function askedWindow() {
  const windows = openMainWindows();
  const win = windows.find((candidate) => candidate.isFocused()) ?? windows[0];
  return win && !win.webContents.isDestroyed() ? win : undefined;
}

type BrowserPage = ReturnType<NonNullable<ConstructorParameters<typeof WindowRuns>[0]["browser"]>>;
let browserPage: (page?: string) => BrowserPage = () => undefined;

/** Names where an ask for a page goes: the web view's page by its id, else the one used last (`webView/start.ts`). */
export function serveBrowserRuns(page: (id?: string) => BrowserPage): void {
  browserPage = page;
}

/**
 * Window commands asked from outside the window, answered by the shell page
 * of the window a window id names, else the focused main window, else the
 * first (`./windowRuns.ts`).
 */
export const windowRuns = new WindowRuns({
  page: () => askedWindow()?.webContents,
  browser: (page) => browserPage(page),
  windowPage: (screen) => windowPages.get(screen),
  front: (named) => {
    const win = named
      ? openMainWindows().find((candidate) => candidate.webContents === named)
      : askedWindow();
    if (win) controlWindow(win, "front");
  },
});
