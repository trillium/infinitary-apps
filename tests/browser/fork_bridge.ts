import type { InvokeChannel, InvokeResponse } from "@shared/ipc";
import { WEB_VIEW_OFF } from "@shared/webViewSetting";

/**
 * What the shared fake bridge (./bridge.ts) answers for the fork's own
 * messages that every window sends, when the test gives no answer of its own.
 */
export const FORK_STANDING_ANSWERS: { [C in InvokeChannel]?: InvokeResponse<C> } = {
  // Settings' General tab asks whether the web view listens; a window with no
  // answer given shows it off (docs/web-view.md, "The setting").
  "inf:webview:state": WEB_VIEW_OFF,
  // The main window tells its own main process the shown card's buttons for Talon
  // (docs/talon-door.md), and main only writes them to a file.
  "inf:keyboard:talon-state": { ok: true },
  // Every window tells its own main process the limit its slow functions go by
  // (docs/fork_slow-calls.md, "The window"), and main only writes them to a file.
  "inf:window:slow-calls": { ok: true },
};
