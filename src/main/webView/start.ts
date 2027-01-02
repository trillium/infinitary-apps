import { homedir } from "node:os";
import { join } from "node:path";
import { asAWebPage } from "@core/askedFromAView";
import { asAPagePress } from "@core/fork_pagePress";
import { servePageRuns } from "@core/fork_pageRuns";
import { runLogFile } from "@core/helper/runAgent";
import { readConversation } from "@core/logLinks/conversation";
import { readHostLog } from "@core/logLinks/hostLog";
import { runLabelOf } from "@shared/codeNames";
import { settingFrom } from "@shared/envSettings";
import { WEB_VIEW_DEFAULT_PORT } from "@shared/webView";
import type { WebViewReachChoice } from "@shared/webViewSetting";
import { ownBuildContents } from "../buildContents";
import type { CardOverlayHost } from "../cardOverlayWindow";
import { onPush } from "../ipc";
import type { KeyReminderStore } from "../keyReminders";
import type { Shell } from "../shell";
import { serveBrowserRuns, windowRuns } from "../shellWindowRuns";
import { ownRunFlavor } from "../workContext";
import { besideWebViewControl } from "./beside";
import { createWebViewControl, type WebViewControl, type WebViewSwitch } from "./control";
import { TailnetName } from "./tailnetName";
import { keylessPeerFor, machineNamer, ownerCheck } from "./tailnetOwner";
import {
  startWebView,
  type WebView,
  type WebViewLocalAnswer,
  type WebViewLogPage,
  webViewReach,
} from "./webView";

type WebViewHostOptions = {
  shell: Shell;
  mainDir: string;
  dataDir: string;
  keyReminders: KeyReminderStore;
  cardOverlay: CardOverlayHost;
};

/**
 * Starts one web view for a setting word (docs/web-view.md). The run's
 * `INFINITARY_WEB_VIEW` is one: `1` serves loopback alone; `tailnet` serves
 * loopback and every Tailscale address this Mac has; one Tailscale address
 * serves loopback and that address, and any other address is refused.
 * `INFINITARY_WEB_VIEW_PORT` names a port; `INFINITARY_WEB_VIEW_REACH=full`
 * gives a page the captain's full reach, which otherwise watches. The link
 * is never logged: a command on this Mac asks for it once with the key
 * written under the data folder, and this Mac's own window shows it.
 */
async function begin(
  options: WebViewHostOptions,
  setting: string,
  reach: WebViewReachChoice,
  keyless: () => boolean,
): Promise<WebView> {
  const { shell, keyReminders, cardOverlay } = options;
  const none =
    (value: unknown): WebViewLocalAnswer =>
    () =>
      value;
  const local: Record<string, WebViewLocalAnswer> = {
    // What a browser tab has instead of a window of this Mac's own.
    "inf:window:state": none({ maximized: false }),
    "inf:window:control": none({ maximized: false }),
    "inf:window:presence": none({ away: false, watched: true }),
    "inf:window:idle": none({ seconds: 0 }),
    "inf:window:fence": (args, client) => {
      client.push("inf:window:fence", { token: args[0] as number });
      return { ok: true };
    },
    "inf:update:unsent": none({ ok: true }),
    "inf:app:build-contents": () => ownBuildContents(),
    "inf:keyboard:keymap": () => shell.keymap.current(),
    "inf:keyboard:reminders": () => keyReminders.current(),
    "inf:keyboard:panels": (args) => shell.keymap.setPanels(args[0] as never),
    "inf:keyboard:offer": none({ ok: true }),
    "inf:keyboard:letter-ran": none({ ok: true }),
    "inf:keyboard:record": none({ ok: true }),
    "inf:overlay:settings": () => cardOverlay.controller.current(),
    "inf:cards:take-notified": none({ cardId: null }),
    "inf:composer:take-kept": none(null),
    "inf:voice:mic-access": none({ access: "unknown" }),
    "inf:devices:this-mac": () => shell.thisMac(),
    "inf:frames:alive": none({ ok: true }),
    // A page answers a window command asked of the browser (docs/web-view.md, "Commands").
    "inf:keyboard:run-answer": (args) => {
      windowRuns.answered(String(args[0]), args[1]);
      return { ok: true };
    },
  };
  const logPage: WebViewLogPage = {
    open: (key) => shell.core()?.services.logs.links.open(key) ?? null,
    swap: (pass) => shell.core()?.services.logs.passes.swap(pass) ?? null,
    conversation: async (query) => {
      const observe = shell.core()?.services.observe;
      return observe?.enabled ? readConversation(observe, query) : null;
    },
    host: (query) =>
      readHostLog({
        file: runLogFile({
          homeDir: homedir(),
          dataDir: options.dataDir,
          label: runLabelOf(ownRunFlavor()),
        }),
        ...query,
      }),
  };
  const port = Number(settingFrom(process.env, "WEB_VIEW_PORT")) || WEB_VIEW_DEFAULT_PORT;
  const web = await startWebView({
    // A page's press that needs the person confirmed asks no prompt here (`asAPagePress`).
    dispatch: (channel, args, viewer) =>
      asAWebPage(() => asAPagePress(() => shell.dispatch(channel, args, viewer))),
    onPush,
    local,
    logPage,
    // Saves which panels are open on this Mac: a change a watching page may not make.
    localChanges: new Set(["inf:keyboard:panels"]),
    rendererDir: join(options.mainDir, "../renderer"),
    setting,
    reach,
    linkKeyFile: join(options.dataDir, "web-view", "key"),
    // A page with no key is let in only from the captain's own untagged tailnet devices, while the Settings switch is on.
    keylessPeer: keylessPeerFor(keyless, ownerCheck()),
    pageComputer: machineNamer(),
    usage: async () => {
      const core = shell.core();
      if (!core) throw new Error("Infinitary is starting.");
      return core.dispatch("inf:usage:now", []);
    },
    port,
    log: (line) => console.info(`[infinitary] ${line}`),
  });
  serveBrowserRuns((screen) => web.activePage(screen));
  // The first mate's core answers a run for a page here, in the process that serves the page
  // (docs/screens.md, "A run on a screen"), never by asking a window that may sit in another.
  servePageRuns((ask) => windowRuns.ask(ask));
  return web;
}

/**
 * The web view's switch for this run. Its `open()` starts it at launch when
 * the run asks (`INFINITARY_WEB_VIEW`) or the saved switch is on, which with
 * nothing saved is so for a process that runs an installed home's own first
 * mate (`defaultOn`, docs/web-view.md, "Turning it on"); a start that fails is
 * said and the app goes on. The window turns it on and off from then on.
 */
export function webViewControlFor(
  options: WebViewHostOptions & { defaultOn: boolean },
): WebViewControl {
  const reachWord = settingFrom(process.env, "WEB_VIEW_REACH");
  const control = createWebViewControl({
    file: join(options.dataDir, "web-view.json"),
    launchWord: settingFrom(process.env, "WEB_VIEW"),
    ...(reachWord?.trim() ? { launchReach: webViewReach(reachWord) } : {}),
    defaultOn: options.defaultOn,
    start: (setting, reach, keyless) => begin(options, setting, reach, keyless),
    tailnetName: new TailnetName(),
    log: (line) => console.info(`[infinitary] ${line}`),
  });
  return control;
}

/**
 * The switch of a window beside a command: the command's web view, asked over the
 * local door, never one of its own. `defaultOn` is whether that command serves by
 * default, read from the same facts as its own `webViewSwitchKind`.
 */
export function webViewBesideCommand(
  shell: Shell,
  dataDir: string,
  defaultOn: boolean,
): WebViewSwitch {
  return besideWebViewControl({
    dataDir,
    defaultOn,
    ask: {
      state: () => shell.dispatch("inf:run-web-view:state", []),
      set: (on) => shell.dispatch("inf:run-web-view:set", [on]),
      setReach: (reach) => shell.dispatch("inf:run-web-view:reach", [reach]),
      setKeyless: (on) => shell.dispatch("inf:run-web-view:keyless", [on]),
    },
  });
}

/**
 * Which switch a process has (docs/web-view.md, "Turning it on"): `default` serves
 * unless a person turned it off, `beside` shows and sets a command's, and
 * `ordinary` serves only when asked. Only an installed app on the account's own
 * data folder is anything else, so a development run, an isolated or test home,
 * a view of another computer and a computer that only runs work stay off.
 */
export function webViewSwitchKind(facts: {
  packaged: boolean;
  isolated: boolean;
  ownDataFolder: boolean;
  runsFirstMate: boolean;
  besideRun: boolean;
  /**
   * Whether the organization's managed policy leaves some network kind open, read
   * at launch. With none open the home listens on loopback alone
   * (docs/managed-policy.md, "Remote access by kind"), so it serves only when asked.
   */
  networkOpen: boolean;
}): "default" | "beside" | "ordinary" {
  if (!facts.packaged || facts.isolated || !facts.ownDataFolder) return "ordinary";
  if (facts.runsFirstMate) return facts.networkOpen ? "default" : "ordinary";
  return facts.besideRun ? "beside" : "ordinary";
}
