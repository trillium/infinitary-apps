import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { hostEnv } from "@core/hostEnv";
import { trailSystemOf } from "@core/interactionTrail/env";
import { readTrail } from "@core/interactionTrail/trailLog";
import { appPathsFor } from "@core/paths";
import { hostPlatform } from "@core/platform";
import { app } from "electron";
import { ownBuildIdentity } from "./buildIdentity";
import { controlWindow } from "./windowControls";
import { WindowRuns } from "./windowRuns";
import { type KeptError, windowStateRuns } from "./windowState";
import { openMainWindows } from "./windows";

/** The main window an ask goes to: the focused one, else the first. */
function askedWindow() {
  const windows = openMainWindows();
  const win = windows.find((candidate) => candidate.isFocused()) ?? windows[0];
  return win && !win.webContents.isDestroyed() ? win : undefined;
}

type BrowserPage = ReturnType<NonNullable<ConstructorParameters<typeof WindowRuns>[0]["browser"]>>;
let browserPage: () => BrowserPage = () => undefined;

/** Names where an ask for the browser goes: the web view's page the person used last (`webView/start.ts`). */
export function serveBrowserRuns(page: () => BrowserPage): void {
  browserPage = page;
}

/**
 * Window commands asked from outside the window, answered by the shell page
 * of the focused main window, else the first (`./windowRuns.ts`).
 */
export const windowRuns = new WindowRuns({
  page: () => askedWindow()?.webContents,
  browser: () => browserPage(),
  front: () => {
    const win = askedWindow();
    if (win) controlWindow(win, "front");
  },
});

type WebLogs = () => { at: number; level: string; text: string }[];
let webLogs: WebLogs = () => [];

/** Names where the web view's page lines are read from (`webView/start.ts`), for a state read of its page. */
export function serveBrowserLogs(logs: WebLogs): void {
  webLogs = logs;
}

/** When this app started, which the errors a state read reports begin at. */
const STARTED_AT = Date.now() - process.uptime() * 1000;

/** How long `git status` may take for a source run's edits before the read says it could not tell. */
const STATUS_MS = 3_000;

function uncommittedFiles(): Promise<number | undefined> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["status", "--porcelain"],
      { cwd: app.getAppPath(), env: hostEnv(), timeout: STATUS_MS, maxBuffer: 4_000_000 },
      (error, stdout) =>
        resolve(error ? undefined : stdout.split("\n").filter((line) => line.length > 0).length),
    );
  });
}

function windowErrors(): KeptError[] {
  const path = appPathsFor(app.getPath("userData")).trailLogPath;
  const errors: KeptError[] = [];
  for (const record of readTrail(path, STARTED_AT))
    if (record.kind === "error" && record.side === "window")
      errors.push({ at: record.at, message: record.message, stack: record.stack });
  return errors;
}

/**
 * Every window ask the shell page answers, and the state ask the app
 * completes with what the page cannot know: the build, the window's frame
 * and the errors since the app started (`./windowState.ts`).
 */
export const windowRunsWithState = windowStateRuns(
  windowRuns.ask,
  {
    get app() {
      return app.getVersion();
    },
    get build() {
      return ownBuildIdentity();
    },
    electron: process.versions.electron ?? "",
    system: trailSystemOf(hostPlatform()),
    uncommitted: uncommittedFiles,
    frame: () => {
      const win = askedWindow();
      if (!win) return undefined;
      const { width, height } = win.getBounds();
      return { width, height, fullScreen: win.isFullScreen() };
    },
    errors: (page) =>
      page === "browser"
        ? webLogs()
            .filter((line) => line.level === "error")
            .map((line) => ({ at: line.at, message: line.text }))
        : windowErrors(),
  },
  homedir(),
);
