import { join } from "node:path";
import type { InvokeResponse } from "@shared/ipc";
import type { WebViewReachChoice, WebViewState } from "@shared/webViewSetting";
import { readSavedWebView, savedChoice, type WebViewSwitch } from "./control";

/**
 * How a window beside a command shows and sets that command's web view
 * (docs/web-view.md, "A window beside a command"). The command serves it; the
 * window starts no second server. It asks over its local door, through the
 * program-only channels `inf:run-web-view:*`, which the command answers from its
 * own control, so the run's token stays in the command's memory behind the
 * door's checks and a page or `infinitary-axi` is never served it.
 */
type Ask = {
  state: () => Promise<InvokeResponse<"inf:run-web-view:state">>;
  set: (on: boolean) => Promise<InvokeResponse<"inf:run-web-view:set">>;
  setReach: (reach: WebViewReachChoice) => Promise<InvokeResponse<"inf:run-web-view:reach">>;
  setKeyless: (on: boolean) => Promise<InvokeResponse<"inf:run-web-view:keyless">>;
};

export function besideWebViewControl(options: {
  dataDir: string;
  ask: Ask;
  /** Whether the command beside this window serves by default (`webViewSwitchKind`). */
  defaultOn: boolean;
}): WebViewSwitch {
  const savedFile = join(options.dataDir, "web-view.json");

  /** What the section shows while no command answers: not listening, and what a saved choice would do. */
  const notListening = (): WebViewState => {
    const kept = readSavedWebView(savedFile);
    const saved = savedChoice(kept, options.defaultOn);
    return {
      on: false,
      saved: saved.on,
      fromLaunch: false,
      reach: saved.reach,
      savedReach: saved.reach,
      beside: true,
      addresses: [],
      links: [],
      phoneLink: null,
      problem: null,
      keyless: kept.keyless,
    };
  };

  return {
    state: async () => {
      try {
        return { ...(await options.ask.state()), beside: true };
      } catch {
        return notListening();
      }
    },
    set: async (on) => ({ ...(await options.ask.set(on)), beside: true }),
    setReach: async (reach) => ({ ...(await options.ask.setReach(reach)), beside: true }),
    setKeyless: async (on) => ({ ...(await options.ask.setKeyless(on)), beside: true }),
    open: async () => {},
    close: async () => {},
  };
}
