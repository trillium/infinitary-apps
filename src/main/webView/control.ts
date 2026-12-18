import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { writePrivate } from "@core/devices/identity";
import { logPageAddress } from "@shared/logLinks";
import {
  DEFAULT_SAVED_WEB_VIEW,
  type SavedWebView,
  savedWebViewSchema,
  WEB_VIEW_OFF,
  type WebViewState,
} from "@shared/webViewSetting";
import type { TailnetName } from "./tailnetName";
import type { WebView } from "./webView";
import { WEB_VIEW_TAILNET_WORD } from "./webView";

/**
 * The web view's switch (docs/web-view.md, "The setting"): starts and stops
 * the web view while the app keeps running, keeps the person's choice in one
 * file of this computer's own, and tells the window where it listens and the
 * links a person opens. The one writer of that file.
 *
 * A run started with `INFINITARY_WEB_VIEW` asks for it whatever the file holds,
 * with that setting's address; turning the switch on later, with no such
 * setting, listens on loopback and every Tailscale address this Mac has. Each
 * start makes a new token, so the links change with it.
 */
export type WebViewControl = {
  state(): WebViewState;
  /** Where a device opens the log page, as `host:port`, or null while the web view is off. */
  logPage(): string | null;
  /** Starts or stops the web view and saves the choice; answers the state it reached. */
  set(on: boolean): Promise<WebViewState>;
  /** Saves whether your own tailnet devices open the page with no link, and answers the state; a running page follows at once. */
  setKeyless(on: boolean): Promise<WebViewState>;
  /** Opens the web view at launch when the run or the saved choice asks. */
  open(): Promise<void>;
  /** Stops the web view without changing the saved choice, as quitting does. */
  close(): Promise<void>;
};

export type WebViewControlOptions = {
  /** The file holding the saved choice. */
  file: string;
  /** The run's own `INFINITARY_WEB_VIEW` setting, when it asked, else undefined. */
  launchSetting: string | undefined;
  /**
   * Starts a web view for a setting word; throws why it could not. `keyless`
   * reads the saved switch whenever a device asks, so a change reaches a running page.
   */
  start: (setting: string, keyless: () => boolean) => Promise<WebView>;
  tailnetName: TailnetName;
  log?: (line: string) => void;
};

function readSaved(file: string): SavedWebView {
  try {
    return savedWebViewSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return DEFAULT_SAVED_WEB_VIEW;
  }
}

function reason(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught);
}

export function createWebViewControl(options: WebViewControlOptions): WebViewControl {
  const log = options.log ?? (() => {});
  let saved = readSaved(options.file);
  let running: WebView | null = null;
  let problem: string | null = null;
  // Changes follow one another: a start and a stop never overlap.
  let queue: Promise<unknown> = Promise.resolve();

  const state = (): WebViewState =>
    running
      ? {
          on: true,
          saved: saved.on,
          fromLaunch: options.launchSetting !== undefined,
          reach: running.reach,
          addresses: running.addresses,
          links: running.links,
          phoneLink: running.phoneLink,
          problem,
          keyless: saved.keyless,
        }
      : {
          ...WEB_VIEW_OFF,
          saved: saved.on,
          fromLaunch: options.launchSetting !== undefined,
          problem,
          keyless: saved.keyless,
        };

  const save = (next: SavedWebView) => {
    saved = next;
    try {
      mkdirSync(dirname(options.file), { recursive: true });
      writePrivate(options.file, JSON.stringify(saved));
    } catch (caught) {
      // The change still holds for this run.
      // i18n-exempt: a log line
      log(`web view: could not save its switch: ${reason(caught)}`);
    }
  };

  async function begin(): Promise<void> {
    if (running) return;
    try {
      running = await options.start(
        options.launchSetting ?? WEB_VIEW_TAILNET_WORD,
        () => saved.keyless,
      );
      problem = null;
      // A browser keeps its log link for the address it was first handed, so even the first has to carry the name.
      const address = logPageAddress(state());
      if (address !== null) void options.tailnetName.find(address);
    } catch (caught) {
      problem = reason(caught);
      // i18n-exempt: a log line
      log(`web view did not start: ${problem}`);
    }
  }

  async function end(): Promise<void> {
    const web = running;
    running = null;
    if (web) await web.close();
  }

  const later = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => {});
    return next;
  };

  return {
    state,
    logPage: () => {
      const address = logPageAddress(state());
      return address === null ? null : options.tailnetName.named(address);
    },
    open: () =>
      later(async () => {
        if (options.launchSetting === undefined && !saved.on) return;
        await begin();
      }),
    set: (on) =>
      later(async () => {
        if (on) {
          // A start that fails leaves the switch off, and says why.
          await begin();
          if (running) save({ ...saved, on: true });
        } else {
          problem = null;
          save({ ...saved, on: false });
          await end();
        }
        return state();
      }),
    setKeyless: (on) =>
      later(async () => {
        save({ ...saved, keyless: on });
        return state();
      }),
    close: () =>
      later(async () => {
        await end();
      }),
  };
}
