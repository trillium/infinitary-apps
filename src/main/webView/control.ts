import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { writePrivate } from "@core/devices/identity";
import { logPageAddress } from "@shared/logLinks";
import {
  DEFAULT_SAVED_WEB_VIEW,
  type SavedWebView,
  savedWebViewSchema,
  WEB_VIEW_OFF,
  type WebViewReachChoice,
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
 * What is saved is only what a person chose: with no `on` saved, a home that
 * serves by default (`defaultOn`) reads it as on, and one that does not reads
 * it as off; with no `reach` saved, that home reads full and the others watch.
 * A run started with `INFINITARY_WEB_VIEW` asks for it whatever the file
 * holds, with that setting's address, and one started with it off keeps it off;
 * `INFINITARY_WEB_VIEW_REACH` likewise wins at launch. Turning the switch on
 * later, with no such setting, listens on loopback and every Tailscale address
 * this Mac has. Each start makes a new token, so the links change with it.
 */
export type WebViewControl = {
  state(): WebViewState;
  /** Where a device opens the log page, as `host:port`, or null while the web view is off. */
  logPage(): string | null;
  /** Starts or stops the web view and saves the choice; answers the state it reached. */
  set(on: boolean): Promise<WebViewState>;
  /** Saves the reach and, while listening, starts again with it; answers the state it reached. */
  setReach(reach: WebViewReachChoice): Promise<WebViewState>;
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
  /** The run's own `INFINITARY_WEB_VIEW` said off: nothing starts at launch, whatever is saved. */
  launchOff?: boolean;
  /** The run's own `INFINITARY_WEB_VIEW_REACH`, when it set one. */
  launchReach?: WebViewReachChoice;
  /** This process runs an installed home's own first mate, so nothing saved reads as on and full. */
  defaultOn: boolean;
  /**
   * Starts a web view for a setting word and reach; throws why it could not.
   * `keyless` reads the saved switch whenever a device asks, so a change reaches a running page.
   */
  start: (setting: string, reach: WebViewReachChoice, keyless: () => boolean) => Promise<WebView>;
  tailnetName: TailnetName;
  /** Told the state after every change, for the window beside this command. */
  publish?: (state: WebViewState) => void;
  log?: (line: string) => void;
};

/**
 * The saved choice. A file that is not there saves nothing; a file there that
 * cannot be read or parsed is off, keyless devices too, since every doubt refuses.
 */
export function readSavedWebView(file: string): SavedWebView {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (caught) {
    return (caught as NodeJS.ErrnoException).code === "ENOENT"
      ? DEFAULT_SAVED_WEB_VIEW
      : { on: false, keyless: false };
  }
  try {
    return savedWebViewSchema.parse(JSON.parse(text));
  } catch {
    return { on: false, keyless: false };
  }
}

/** What a home reads when a person has saved nothing: the default's reach. */
export function defaultReach(defaultOn: boolean): WebViewReachChoice {
  return defaultOn ? "full" : "watch";
}

function reason(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught);
}

export function createWebViewControl(options: WebViewControlOptions): WebViewControl {
  const log = options.log ?? (() => {});
  let saved = readSavedWebView(options.file);
  const savedOn = () => saved.on ?? options.defaultOn;
  const savedReach = () => saved.reach ?? defaultReach(options.defaultOn);
  // What the next start uses: the run's own word wins until the person picks one.
  let reachNow: WebViewReachChoice = options.launchReach ?? savedReach();
  let running: WebView | null = null;
  let problem: string | null = null;
  // Changes follow one another: a start and a stop never overlap.
  let queue: Promise<unknown> = Promise.resolve();

  const state = (): WebViewState =>
    running
      ? {
          on: true,
          saved: savedOn(),
          fromLaunch: options.launchSetting !== undefined,
          reach: running.reach,
          savedReach: savedReach(),
          beside: false,
          addresses: running.addresses,
          links: running.links,
          phoneLink: running.phoneLink,
          problem,
          keyless: saved.keyless,
        }
      : {
          ...WEB_VIEW_OFF,
          saved: savedOn(),
          fromLaunch: options.launchSetting !== undefined,
          reach: reachNow,
          savedReach: savedReach(),
          problem,
          keyless: saved.keyless,
        };

  const changed = () => options.publish?.(state());

  const save = (patch: Partial<SavedWebView>) => {
    saved = { ...saved, ...patch };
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
        reachNow,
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
        if (options.launchOff) return changed();
        if (options.launchSetting === undefined && !savedOn()) return changed();
        await begin();
        changed();
      }),
    set: (on) =>
      later(async () => {
        if (on) {
          // A start that fails leaves the switch off, and says why.
          await begin();
          if (running) save({ on: true });
        } else {
          problem = null;
          save({ on: false });
          await end();
        }
        changed();
        return state();
      }),
    setReach: (reach) =>
      later(async () => {
        reachNow = reach;
        save({ reach });
        if (running) {
          await end();
          await begin();
        }
        changed();
        return state();
      }),
    setKeyless: (on) =>
      later(async () => {
        save({ keyless: on });
        // Pages already let in with no key are dropped at once when the switch goes off.
        if (!on) running?.dropKeyless();
        changed();
        return state();
      }),
    close: () =>
      later(async () => {
        await end();
        changed();
      }),
  };
}
