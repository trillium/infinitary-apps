import { writeFile } from "node:fs/promises";
<<<<<<< ours
import { isIP } from "node:net";
import { homedir } from "node:os";
||||||| base
import { isIP } from "node:net";
=======
>>>>>>> theirs
import { basename, join } from "node:path";
import { importChosenFile, inspectPath } from "@core/attachments";
import type { BrowserViewer } from "@core/browser/browserViews";
import { CONTRACT_CHANGES } from "@core/connection/contractChanges";
import { setUpHere, setUpStandIns } from "@core/devices/setUpHere";
import { systemSsh } from "@core/devices/ssh";
import {
  saveAllIntoDownloads,
  saveBytesIntoDownloads,
  saveIntoDownloads,
} from "@core/files/downloadsSave";
import type { HostCapabilities } from "@core/index";
<<<<<<< ours
import { isAllowedWindowOpenUrl, linkedComputerNames } from "@core/openExternal";
import { appPathsFor } from "@core/paths";
||||||| base
import { isAllowedOpenExternalUrl } from "@core/openExternal";
=======
import { opensFromCard } from "@core/openExternal";
>>>>>>> theirs
import { hostPlatform, hostSystemVersion } from "@core/platform";
import { writePrivateFile } from "@core/secrets/custody";
import { readStandIns } from "@core/standIns";
import { CHOSEN_FILES_MAX } from "@shared/attachments";
import { type CardFileSaved, taskFileKey } from "@shared/cardFiles";
import { isSystemSettingsPaneAddress } from "@shared/fork_screenStep";
import * as m from "@shared/i18n/messages.generated";
import {
  CORE_INVOKE_CHANNELS,
  PROGRAM_ONLY_CHANNELS,
  type PushChannel,
  type PushPayload,
} from "@shared/ipc";
import { isMoveCommand } from "@shared/keyboard";
import { STAR_PAGE_URL } from "@shared/releaseTracking";
import type { ResetAnswer } from "@shared/reset";
import { RecognizerError, type RecognizerPlace } from "@shared/voiceRecognizer";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  type MessageBoxOptions,
  type OpenDialogOptions,
  shell as systemShell,
  type WebContents,
} from "electron";
import { copyInWindow, showBrowserMenu } from "../browserMenu";
import { ownBuildContents } from "../buildContents";
import { callsHere } from "../callsHere";
import { callShare, followCallPage } from "../callsShared";
import { captorOf, captures } from "../capture";
import type { CardOverlayHost } from "../cardOverlayWindow";
import { reportTalonState } from "../commandServer/talonState";
import { readSpokenForms } from "../cursorless/spokenForms";
import type { FileViews } from "../frames/fileViews";
import type { FrameMountRegistry } from "../frames/frameMounts";
import {
  focusedFrameName,
  offerWindowKey,
  pressMoveKey,
  recordWindowKeys,
  sendQuestionKey,
} from "../keyboard";
import type { KeyReminderStore } from "../keyReminders";
import type { WorkLocalYes } from "../localYesWork";
import { noticedCard, takeNotifiedCard } from "../notifiedCard";
import { onPageLeft } from "../pageLeft";
import { presenceWatch } from "../presence";
import type { ResetAsk } from "../reset/inApp";
import type { RendererSourceOptions } from "../security/rendererSource";
import type { Shell } from "../shell";
import { windowRuns } from "../shellWindowRuns";
import { runLogTail, startDetails } from "../startDetails";
import { readAdminStep, runAdminStep } from "../view/adminSteps";
import { windowPicture } from "../view/windowPicture";
import { micAccess, micSettingsUrl } from "../voice/micAccess";
import type { VoiceHelper } from "../voice/voiceHelper";
import type { WebViewSwitch } from "../webView/control";
import { controlWindow, windowState } from "../windowControls";
import { pushWindows } from "../windows";
import { markDownload } from "./downloadMark";
import { removeDroppedFile } from "./droppedFile";
import { eventBatch } from "./eventBatch";
import { pictureFile } from "./pictureSave";
import { followInvokes, forwardInvoke, handleInvoke } from "./registry";
import { SavedCardFileStore } from "./savedCardFiles";
<<<<<<< ours
import { AppTrail } from "./trail";
import { ownTrailSelf } from "./trailSelf";
||||||| base
=======
import { openScreenSharing } from "./screenSharing";
>>>>>>> theirs

/**
 * The Electron transport adapter (daemon study D1). Core-surface channels
 * are forwarded wholesale to the shell - this Mac's core, or the Mac this
 * app controls (docs/view.md) - and this file names none of them; only the
 * shell's own surface is handled here: the browser it opens links in, the
 * folder picker, frames, microphone access, and what this app is.
 */

/** A Mac's Sharing settings, where Remote Login is turned on. */
const SHARING_SETTINGS_URL = "x-apple.systempreferences:com.apple.Sharing-Settings.extension";

<<<<<<< ours
/** A link's host, for a log line: an address can carry a secret in its path or fragment. */
function logHost(url: unknown): string {
  try {
    return new URL(String(url)).host;
  } catch {
    // i18n-exempt: a log line
    return "(not an address)";
  }
}
||||||| base
=======
/** The desktop app's own window runs in no browser (docs/browser-door.md, "Notifications"). */
const NO_BROWSER_HERE = { state: "unsupported" } as const;
>>>>>>> theirs

const announcements = eventBatch((events) => send("inf:events", events));

export function broadcast<C extends PushChannel>(channel: C, payload: PushPayload<C>): void {
  if (channel === "inf:event") {
    announcements.add(payload as PushPayload<"inf:event">);
    return;
  }
  // Keep ordering with cards and board pushes too.
  announcements.flush();
  send(channel, payload);
}

function send<C extends PushChannel>(channel: C, payload: PushPayload<C>): void {
  for (const win of pushWindows()) win.webContents.send(channel, payload);
  for (const listener of [...pushListeners]) listener(channel, payload);
}

const pushListeners = new Set<(channel: PushChannel, payload: unknown) => void>();

/** Hears every push the windows hear (the web view's pages, docs/web-view.md); returns how to stop. */
export function onPush(listener: (channel: PushChannel, payload: unknown) => void): () => void {
  pushListeners.add(listener);
  return () => pushListeners.delete(listener);
}

export type IpcOptions = {
  rendererSource: RendererSourceOptions;
  dataDir: string;
  shell: Shell;
  /** The key reminder's switch and the keys pressed (docs/keyboard.md, "The key reminder"). */
  keyReminders: KeyReminderStore;
  /** The card overlay's switch, key and panel (docs/card-overlay.md). */
  cardOverlay: CardOverlayHost;
  /** The web view's switch (docs/web-view.md, "The setting"). */
  webView: WebViewSwitch;
  host: HostCapabilities;
  frameMounts: FrameMountRegistry;
  /** The file viewer's open views (`../frames/fileViews`). */
  fileViews: FileViews;
  /** Where this computer transcribes, asked once per run, and the voice helper that does it there. */
  voice: {
    place: () => Promise<RecognizerPlace>;
    helper: Pick<VoiceHelper, "warmUp" | "transcribe">;
    /** Keeps a line in the app's voice log. */
    log: (line: string) => void;
  };
  /** Reset Infinitary, once the person confirmed it in Settings (./reset/running.ts). */
  reset: (ask?: ResetAsk) => Promise<ResetAnswer>;
  /** The yes of the work this computer runs for another first mate (docs/managed-policy.md, "A yes on this computer"). */
  workLocalYes: WorkLocalYes;
};

export function registerIpc(options: IpcOptions): void {
  const {
    rendererSource,
    dataDir,
    shell,
    keyReminders,
    cardOverlay,
    webView,
    host,
    frameMounts,
    fileViews,
    voice,
    reset,
    workLocalYes,
  } = options;

  // The protocol proper: one adapter over the dispatcher, with no
  // per-channel knowledge beyond the program-only skip below. A channel
  // added to the core surface is served here the day it is declared.
  // Each window is its own viewer of a task's browser (docs/task-browser.md,
  // "The view"): pictures of a page it watches go to it alone, and stop when
  // it loads another document or goes.
  const viewers = new WeakMap<WebContents, BrowserViewer>();
  const viewerOf = (sender: WebContents): BrowserViewer => {
    const known = viewers.get(sender);
    if (known) return known;
    let listeners: (() => void)[] = [];
    const gone = () => {
      const heard = listeners;
      listeners = [];
      for (const listener of heard) listener();
    };
    sender.once("destroyed", gone);
    sender.on("did-navigate", gone);
    // A page that died is gone as well, even one the app never loads again
    // (../rendererRecovery.ts): it watches no browser and holds no call.
    sender.on("render-process-gone", gone);
    // The overlay's panel leaves as it hides, before it is destroyed: a call it started ends then
    // (docs/live-voice/in-the-card-overlay.md).
    onPageLeft(sender, gone);
    const viewer: BrowserViewer = {
      show: (frame) => {
        if (!sender.isDestroyed()) sender.send("inf:browser:frame", frame);
      },
      hear: (live) => {
        callsHere.heard(live);
        if (!sender.isDestroyed()) sender.send("inf:call:live", live);
      },
      onGone: (listener) => listeners.push(listener),
      // A window of this program is built with every change its first mate has.
      changes: CONTRACT_CHANGES.names,
      picture: () => windowPicture(sender),
      runPage: sender,
    };
    viewers.set(sender, viewer);
    return viewer;
  };
  // The interaction trail (docs/interaction-trail.md): it follows every
  // request registered below, so it is in place before the first.
  const trail = new AppTrail({
    path: appPathsFor(dataDir).trailLogPath,
    self: ownTrailSelf(),
    dispatch: (channel, args) => shell.dispatch(channel, args),
    save: (name, data) =>
      saveBytesIntoDownloads({ folder: app.getPath("downloads"), name, data, mark: markDownload }),
    homeFolder: homedir(),
    shown: () => shell.shownId(),
  });
  followInvokes(trail);
  handleInvoke("inf:trail:note", rendererSource, (event, note) => {
    trail.note(event.sender.id, note);
    return { ok: true as const };
  });
  // Help -> Export Interaction Trail, or its command: the file in Downloads,
  // and a box that says so with its folder one press away. The answer goes
  // before the box closes, so the export's own press ends as it is written.
  handleInvoke("inf:trail:export", rendererSource, async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const box = (options: MessageBoxOptions) =>
      (owner ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options)).catch(
        () => ({ response: -1 }),
      );
    let saved: Awaited<ReturnType<AppTrail["export"]>>;
    try {
      saved = await trail.export();
    } catch (error) {
      void box({
        type: "warning",
        message: m.dialogTrailNotSaved(),
        detail: error instanceof Error ? error.message : String(error),
        buttons: [m.dialogOk()],
      });
      throw error;
    }
    const { path, ...exported } = saved;
    void box({
      type: "info",
      message: m.dialogTrailSaved({ name: exported.savedAs }),
      detail: exported.homeMissing
        ? m.dialogTrailSavedWithoutFirstMate({ reason: exported.homeMissing })
        : m.dialogTrailSavedDetail(),
      buttons: [m.dialogOk(), m.dialogShowInFolder()],
      defaultId: 0,
      cancelId: 0,
    }).then(({ response }) => {
      if (response === 1) systemShell.showItemInFolder(path);
    });
    return exported;
  });

  for (const channel of CORE_INVOKE_CHANNELS) {
    // What only this program asks of the first mate, such as a held link, never reaches the page.
    if (PROGRAM_ONLY_CHANNELS.has(channel)) continue;
    forwardInvoke(channel, rendererSource, (name, args, sender) =>
      shell.dispatch(name, args as unknown[], viewerOf(sender)),
    );
  }

  handleInvoke("inf:local-yes:work-get", rendererSource, () => workLocalYes.get());
  handleInvoke("inf:local-yes:work-answer", rendererSource, (_event, ask, answer) =>
    workLocalYes.answer(ask, answer),
  );
  handleInvoke("inf:local-yes:work-end", rendererSource, (_event, device) =>
    workLocalYes.end(device),
  );

  // What this app is on its Mac, joining another with a pasted link, and
  // leaving it (docs/view.md).
  handleInvoke("inf:devices:this-mac", rendererSource, () => shell.thisMac());
<<<<<<< ours
  // The person's own Talon words, from this computer's home folder whatever first mate
  // the window shows (docs/hats.md, "The cheatsheet").
  handleInvoke("inf:cursorless:spoken-forms", rendererSource, () => readSpokenForms(homedir()));
  // Never accept a URL from the page or widen the general external-link gate to VNC.
  handleInvoke("inf:devices:screen-sharing", rendererSource, async () => {
    const target = screenSharingHost(shell.thisMac(), hostPlatform() === "darwin");
    if (!target) return false;
    const ip = isIP(target);
    if (!ip && !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+\.?$/i.test(target)) return false;
    const address = ip === 6 ? `[${target}]` : target;
    await host.openExternal(`vnc://${address}`);
    return true;
  });
||||||| base
  // Never accept a URL from the page or widen the general external-link gate to VNC.
  handleInvoke("inf:devices:screen-sharing", rendererSource, async () => {
    const target = screenSharingHost(shell.thisMac(), hostPlatform() === "darwin");
    if (!target) return false;
    const ip = isIP(target);
    if (!ip && !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+\.?$/i.test(target)) return false;
    const address = ip === 6 ? `[${target}]` : target;
    await host.openExternal(`vnc://${address}`);
    return true;
  });
=======
  handleInvoke("inf:devices:screen-sharing", rendererSource, (_event, computerId) =>
    openScreenSharing(computerId, {
      mac: hostPlatform() === "darwin",
      thisMac: () => shell.thisMac(),
      addressOf: async (id) => shell.dispatch("inf:devices:screen-address", [id]),
      open: (url) => host.openExternal(url),
    }),
  );
>>>>>>> theirs
  handleInvoke("inf:devices:local-tailscale:get", rendererSource, () => shell.tailscale.status());
  handleInvoke("inf:devices:local-tailscale:set", rendererSource, (_event, args) =>
    shell.tailscale.setEnabled(args.enabled),
  );
  handleInvoke("inf:devices:local-tailscale:logout", rendererSource, () =>
    shell.tailscale.logout(),
  );
  handleInvoke("inf:devices:join", rendererSource, (_event, link) => shell.join(link));
  handleInvoke("inf:devices:join-at", rendererSource, (_event, address, options) =>
    shell.joinAt(address, options),
  );
  handleInvoke("inf:devices:join-held", rendererSource, (_event, choice) => shell.joinHeld(choice));
  // The first mates this computer keeps, each with its link's reach (docs/view.md, "Several first mates").
  handleInvoke("inf:devices:first-mates", rendererSource, () => shell.readFirstMates());
  handleInvoke("inf:devices:show-first-mate", rendererSource, (_event, id) =>
    shell.showFirstMate(id),
  );
  // Only a browser's page asks its browser; the desktop app has its own notifications.
  handleInvoke("inf:browsers:notifications-here", rendererSource, () => NO_BROWSER_HERE);
  handleInvoke("inf:browsers:notify-here", rendererSource, () => NO_BROWSER_HERE);
  handleInvoke("inf:devices:leave", rendererSource, async (_event, id) => {
    await shell.leave(id);
    return { ok: true as const };
  });
  handleInvoke("inf:devices:take-over", rendererSource, (_event, firstMate) =>
    shell.takeOver(firstMate),
  );
  // Try it under the Controlling row (docs/view.md, "Out of reach: another address").
  handleInvoke("inf:devices:reach-at", rendererSource, (_event, address) => shell.reachAt(address));
  // Set up from your first mate's computer, at the first launch (docs/view.md, "Joining").
  // A development or end-to-end run reads its own stand-ins; an installed app reads none.
  const standIns = readStandIns(host.app.packaged, process.env);
  const setUpRead = setUpStandIns(standIns);
  handleInvoke("inf:admin-step:read", rendererSource, (_event, source) =>
    readAdminStep(shell.adminConnection(), source).catch(() => null),
  );
  handleInvoke("inf:admin-step:run", rendererSource, async (_event, offer, password) => {
    try {
      const ssh = standIns.ssh ? { program: standIns.ssh, args: [] } : systemSsh();
      return await runAdminStep(shell.adminConnection(), ssh, offer, password);
    } catch {
      return "unknown" as const;
    } finally {
      password.fill(0);
    }
  });
  handleInvoke("inf:devices:set-up-here", rendererSource, (_event, reads) =>
    setUpHere({ ...setUpRead, reads }),
  );
  handleInvoke("inf:devices:open-sharing", rendererSource, async () => {
    if (hostPlatform() === "darwin") await host.openExternal(SHARING_SETTINGS_URL);
    return { ok: true as const };
  });
  handleInvoke("inf:devices:control-from-here", rendererSource, async () => ({
    followed: await shell.controlFromHere(),
  }));
  handleInvoke("inf:devices:follow-added", rendererSource, async () => ({
    followed: await shell.followAdded(),
    ...shell.followsAdded(),
  }));
  // Try again on a Mac whose work could not be set up (docs/view.md, "A Mac that runs work").
  handleInvoke("inf:devices:set-up-work", rendererSource, async () => {
    await shell.checkWork();
    return { ok: true as const };
  });

  // Whether a window holds words not yet sent, until it closes (docs/view.md,
  // "Following the home's version").
  const followedUnsent = new WeakSet<WebContents>();
  handleInvoke("inf:update:unsent", rendererSource, (event, holds) => {
    const sender = event.sender;
    const id = sender.id;
    if (!followedUnsent.has(sender)) {
      followedUnsent.add(sender);
      sender.once("destroyed", () => shell.windowUnsent(id, false));
    }
    shell.windowUnsent(id, holds);
    return { ok: true as const };
  });
  // The size and movement keys chosen by name in command search run their
  // keys' own handlers (docs/keyboard.md).
  handleInvoke("inf:keyboard:run", rendererSource, (event, command) => {
    if (isMoveCommand(command)) pressMoveKey(event.sender, command);
    else shell.size[command]();
    return { ok: true as const };
  });
  // The window's installed keys, a person's change to them, and recording
  // one in Keyboard settings (docs/keyboard.md).
  handleInvoke("inf:keyboard:keymap", rendererSource, () => shell.keymap.current());
  handleInvoke("inf:keyboard:save", rendererSource, (_event, keymap) => shell.keymap.save(keymap));
  handleInvoke("inf:keyboard:reminders", rendererSource, () => keyReminders.current());
  handleInvoke("inf:keyboard:reminders:set", rendererSource, (_event, next) =>
    keyReminders.change(next),
  );
  // The web view's switch and where it listens, for this computer's own window alone (docs/web-view.md).
  handleInvoke("inf:webview:state", rendererSource, () => webView.state());
  handleInvoke("inf:webview:set", rendererSource, (_event, on) => webView.set(on));
  handleInvoke("inf:webview:keyless:set", rendererSource, (_event, on) => webView.setKeyless(on));
  handleInvoke("inf:webview:reach", rendererSource, (_event, reach) => webView.setReach(reach));
  handleInvoke("inf:overlay:settings", rendererSource, () => cardOverlay.controller.current());
  handleInvoke("inf:overlay:settings:set", rendererSource, (_event, next) => cardOverlay.set(next));
  // The rest are the overlay page's alone: any other page asking changes nothing.
  // A page loaded on a notification hears this only once the key is pressed, so it shows the newest one's card.
  handleInvoke("inf:overlay:start", rendererSource, async (event) => {
    const panel = cardOverlay.panelOf(event.sender);
    if (!panel) return { cardId: null, lent: null };
    await cardOverlay.controller.pressed(panel);
    // Lent at the key, so the box opens with the words the window holds as it is pressed, or those kept.
    return { cardId: noticedCard(), lent: await cardOverlay.drafts.lend() };
  });
  handleInvoke("inf:overlay:hand-back", rendererSource, (event, lent) => {
    if (cardOverlay.panelOf(event.sender)) cardOverlay.drafts.handBack(lent);
    return { ok: true as const };
  });
  // Kept words go to one window, once (`DraftRelay.takeKept`); the overlay's own page takes none.
  handleInvoke("inf:composer:take-kept", rendererSource, (event) =>
    cardOverlay.panelOf(event.sender) ? null : cardOverlay.drafts.takeKept(),
  );
  // A window's words go back to be kept (`DraftRelay.keep`); the overlay's own page hands back instead.
  handleInvoke("inf:composer:keep", rendererSource, (event, draft) => {
    if (!cardOverlay.panelOf(event.sender)) cardOverlay.drafts.keep(draft);
    return { ok: true as const };
  });
  // Taken only from the window the overlay asked (`DraftRelay.lent`).
  handleInvoke("inf:composer:lent", rendererSource, (event, lent) => {
    cardOverlay.drafts.lent(event.sender, lent);
    return { ok: true as const };
  });
  handleInvoke("inf:overlay:ready", rendererSource, (event, { cards }) => {
    const panel = cardOverlay.panelOf(event.sender);
    if (panel) cardOverlay.controller.ready(panel, cards);
    return { ok: true as const };
  });
  handleInvoke("inf:overlay:hide", rendererSource, (event) => {
    const panel = cardOverlay.panelOf(event.sender);
    if (panel) cardOverlay.controller.hideAsked(panel);
    return { ok: true as const };
  });
  handleInvoke("inf:overlay:wide", rendererSource, (event, wide) => {
    cardOverlay.wide(event.sender, wide);
    return { ok: true as const };
  });
  handleInvoke("inf:overlay:pointer", rendererSource, (event, over) => {
    cardOverlay.pointer(event.sender, over);
    return { ok: true as const };
  });
  // One call in every page of this program (../callShare.ts, docs/live-voice.md).
  handleInvoke("inf:call:shared", rendererSource, (event) => {
    followCallPage(event.sender);
    return callShare.shownTo(event.sender);
  });
  handleInvoke("inf:call:share", rendererSource, (event, call) => {
    followCallPage(event.sender);
    callShare.tell(event.sender, call);
    return { ok: true as const };
  });
  handleInvoke("inf:call:ask", rendererSource, (event, ask) => {
    followCallPage(event.sender);
    callShare.ask(event.sender, ask);
    return { ok: true as const };
  });
  handleInvoke("inf:overlay:shape", rendererSource, (event, boxes) => {
    cardOverlay.shape(event.sender, boxes);
    return { ok: true as const };
  });
  // The panels' commands the page has now (docs/keyboard.md, "A panel's commands").
  handleInvoke("inf:keyboard:panels", rendererSource, (_event, panels) =>
    shell.keymap.setPanels(panels),
  );
  handleInvoke("inf:keyboard:offer", rendererSource, (event, press, frame) => {
    offerWindowKey(event.sender, press, frame);
    return { ok: true as const };
  });
  handleInvoke("inf:keyboard:run-answer", rendererSource, (_event, id, answer) => {
    windowRuns.answered(id, answer);
    return { ok: true as const };
  });
  handleInvoke("inf:keyboard:talon-state", rendererSource, (event, state) => {
    reportTalonState(event.sender, state);
    return { ok: true as const };
  });
  handleInvoke("inf:keyboard:send", rendererSource, (event, press, frame, asked) => ({
    sent: sendQuestionKey(event.sender, press, frame, asked),
  }));
  handleInvoke("inf:keyboard:letter-ran", rendererSource, () => {
    keyReminders.letterCommandRan();
    return { ok: true as const };
  });
  handleInvoke("inf:keyboard:record", rendererSource, (event, recording) => {
    recordWindowKeys(event.sender, recording);
    return { ok: true as const };
  });

  // A refusal or a failure leaves a quiet line (docs/ui-plugins.md, "A
  // frame's links"); refusal returns `{ ok: false, refused: true }` so the
<<<<<<< ours
  // window can surface it.
  handleInvoke("inf:app:open-external", rendererSource, async (_event, url) => {
    // A System Settings pane is a Mac's alone: a card's screen step links one (`isSystemSettingsPaneAddress`).
    const pane = hostPlatform() === "darwin" && isSystemSettingsPaneAddress(url);
    // The person's computer names come from the first mate this window
    // shows, as the window's own link gate read them.
    const computers = () =>
      linkedComputerNames({
        look: () => shell.dispatch("inf:settings:appearance:get", []),
        devices: () => shell.dispatch("inf:devices:list", []),
        own: () => shell.dispatch("inf:devices:own-name", []),
      });
    if (!pane && !(await isAllowedWindowOpenUrl(url, computers))) {
      // A card page's address carries its key in the fragment, so a refused link is logged by its host alone.
      console.warn(
        `[infinitary] link ${logHost(url)}: not opened, it is not an address the app opens`,
      );
||||||| base
  // window can surface it.
  handleInvoke("inf:app:open-external", rendererSource, async (_event, url) => {
    if (!isAllowedOpenExternalUrl(url)) {
      console.warn(`[infinitary] link ${url}: not opened, it is not an address the app opens`);
=======
  // window can surface it. Plain http to a name off this computer opens only
  // when the home's Private sites list covers it (`opensFromCard`).
  handleInvoke("inf:app:open-external", rendererSource, async (event, url) => {
    const opens = await opensFromCard(url, async () => {
      const view = await shell.dispatch("inf:browser:private-sites", [], viewerOf(event.sender));
      return view.sites;
    });
    if (!opens) {
      console.warn(`[infinitary] link ${url}: not opened, it is not an address the app opens`);
>>>>>>> theirs
      return { ok: false as const, refused: true as const };
    }
    try {
      await host.openExternal(url);
    } catch (caught) {
      console.warn(
        `[infinitary] link ${logHost(url)}: not opened, the system could not open it:`,
        caught instanceof Error ? caught.name : caught,
      );
      throw caught;
    }
    // The What's new note's star ask and Settings' Community tab link here:
    // once the person opened the page, later notes leave the ask out
    // (docs/release-notes.md "The star ask"). The first mate's computer keeps
    // it; one too old to take it from here, or out of reach, records nothing.
    if (url === STAR_PAGE_URL)
      shell.dispatch("inf:star:opened", []).catch((caught: unknown) => {
        console.warn("[infinitary] the star page's visit was not recorded:", caught);
      });
    return { ok: true as const };
  });

  handleInvoke("inf:app:open-runbook-folder", rendererSource, async (_event, request) => {
    // The folder is on the first mate's computer, so only a window there opens it:
    // the first mate names it, to its own window or the one opened beside it.
    if (shell.thisMac().role === "view")
      throw new Error("Open this folder on the computer where your first mate lives.");
    const folder = await shell.dispatch("inf:runbooks:folder", [request]);
    const error = await systemShell.openPath(folder);
    if (error) throw new Error("The system could not open this folder. Try again.");
    return { ok: true as const };
  });

  handleInvoke("inf:app:open-secret-drop", rendererSource, async (_event, pass) => {
    // The folder is on the first mate's computer, so only a window there opens it.
    if (shell.thisMac().role === "view")
      throw new Error("Open this folder on the computer where your first mate lives.");
    const answer = await shell.dispatch("inf:secrets:keep-file", [{ pass, show: true }]);
    const folder = (answer as { folder?: string }).folder;
    if (!folder)
      throw new Error((answer as { words?: string }).words ?? "This ask is no longer waiting.");
    const error = await systemShell.openPath(folder);
    if (error) throw new Error("The system could not open this folder. Try again.");
    return { ok: true as const };
  });

  handleInvoke("inf:app:save-secret-template", rendererSource, async (_event, pass) => {
    // The host writes the template the core drew, into this computer's Downloads,
    // so the window needs no browser download.
    const answer = (await shell.dispatch("inf:secrets:keep-file", [{ pass, template: true }])) as {
      template?: string;
      words?: string;
    };
    if (!answer.template) throw new Error(answer.words ?? "This ask is no longer waiting.");
    const saved = await saveBytesIntoDownloads({
      folder: app.getPath("downloads"),
      name: "secrets-template.env",
      data: Buffer.from(answer.template),
      mark: markDownload,
    });
    return { savedAs: saved.savedAs };
  });

  handleInvoke("inf:app:remove-dropped-file", rendererSource, async (_event, path) => {
    await removeDroppedFile(path);
    return { ok: true as const };
  });

  handleInvoke("inf:app:open-kept-files", rendererSource, async () => {
    // The Kept working files folder is on the first mate's computer, so only a window there opens it.
    const services = shell.core()?.services;
    if (shell.thisMac().role === "view" || !services)
      throw new Error("Open this folder on the computer where your first mate lives.");
    const error = await systemShell.openPath(services.keptFiles.folder());
    if (error) throw new Error("The system could not open this folder. Try again.");
    return { ok: true as const };
  });

  // The notice over a window whose command stopped (docs/run.md, "When the command stops").
  handleInvoke("inf:app:start-here", rendererSource, () => shell.startHere());
  handleInvoke("inf:app:start-details", rendererSource, async (_event, action) => {
    const details = shell.commandDetails();
    if (!details) return false;
    const system = hostPlatform();
    // i18n-exempt: OS identifiers in the technical report for maintainers
    const platform = system === "darwin" ? "macOS" : system === "win32" ? "Windows" : "Linux";
    const { facts, url } = startDetails(
      details,
      host.app.version,
      `${platform} ${hostSystemVersion() ?? ""}`,
      process.arch,
    );
    if (action === "report") await host.openExternal(url);
    else {
      // Beside a run, Electron's userData is the window's separate browser profile.
      const tail = await runLogTail(dataDir);
      clipboard.writeText(tail ? `${facts}\n\nrun.log\n${tail}` : facts);
    }
    return true;
  });
  handleInvoke("inf:app:restart-command", rendererSource, () => shell.restartCommand());
  handleInvoke("inf:app:stop-command", rendererSource, () => shell.stopCommand());
  // Only this window's own Reset Infinitary row asks it. On a computer that
  // controls another's first mate, it resets that computer first, then this
  // one (docs/reset.md, "From a computer that controls the first mate").
  handleInvoke("inf:app:reset", rendererSource, () => {
    if (shell.resettable()) return reset();
    const here = shell.thisMac();
    if (shell.controlsAnother() && here.role === "view")
      return reset({ kind: "of-home", home: here.name });
    throw new Error("Infinitary is still starting.");
  });
  handleInvoke("inf:app:quit", rendererSource, () => {
    // After this answer, so the window is not torn down under its own request.
    setImmediate(() => app.quit());
    return { ok: true as const };
  });

  // The window's own buttons where the app draws them (./windowControls.ts),
  // for the window that asks.
  handleInvoke("inf:window:control", rendererSource, (event, control) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win ? controlWindow(win, control) : { maximized: false };
  });
  // A right click a task's page left to the browser: the asking window's own menu.
  handleInvoke("inf:window:browser-menu", rendererSource, (event) => showBrowserMenu(event.sender));
  // The card's Copy beside Annotate: the asking window's own copy command.
  handleInvoke("inf:window:copy", rendererSource, (event) => copyInWindow(event.sender));
  handleInvoke("inf:window:state", rendererSource, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win ? windowState(win) : { maximized: false };
  });
  // Whether someone is at this computer, for the ambient music (../presence.ts).
  handleInvoke("inf:window:presence", rendererSource, () => presenceWatch().presence());
  // How long this computer went untouched, for a card's seen report (../presence.ts).
  handleInvoke("inf:window:idle", rendererSource, () => presenceWatch().idle());
  handleInvoke("inf:app:build-contents", rendererSource, () => ownBuildContents());
  // The window's fence: it comes back on the push queue, after the pending
  // announcements and every push sent to this window before it, which an
  // answer on the invoke queue can overtake (docs/architecture.md section 17).
  handleInvoke("inf:window:fence", rendererSource, (event, token) => {
    announcements.flush();
    if (!event.sender.isDestroyed()) event.sender.send("inf:window:fence", { token });
    return { ok: true as const };
  });

  // A card's file for the captain, saved into this computer's Downloads on
  // his click (docs/card-authoring.md, "Files for the captain"): read a piece
  // at a time from wherever its kept copy is, through the core this window
  // talks to, here or on the other Mac.
  const savedCardFiles = new SavedCardFileStore(join(dataDir, "saved-card-files"));
  handleInvoke("inf:cards:save-file", rendererSource, async (_event, cardId, fileId) => {
    const saved = await saveIntoDownloads({
      folder: app.getPath("downloads"),
      read: (offset) => shell.dispatch("inf:cards:file", [cardId, fileId, offset]),
      mark: markDownload,
    });
    await savedCardFiles.remember(cardId, [{ id: fileId, ...saved }]);
    return saved;
  });
  // The picture viewer's Save to Downloads: the picture or recording shown, as
  // its own file named for the card, into this computer's Downloads.
  handleInvoke("inf:cards:save-picture", rendererSource, async (_event, name, source) => {
    const file = await pictureFile(source, (channel, args) => shell.dispatch(channel, args));
    return saveBytesIntoDownloads({
      folder: app.getPath("downloads"),
      name: `${name.replace(/[\\/:]/g, "-")}.${file.extension}`,
      data: file.data,
      mark: markDownload,
    });
  });
  // The file viewer: each byte through `inf:cards:file`, as a Save reads it.
  handleInvoke("inf:cards:view-file", rendererSource, (_event, cardId, fileId) =>
    fileViews.open(cardId, fileId),
  );
  handleInvoke("inf:cards:view-piece", rendererSource, (_event, viewId, offset) =>
    fileViews.pdfPiece(viewId, offset),
  );
  handleInvoke("inf:cards:view-close", rendererSource, (_event, viewId) => {
    fileViews.close(viewId);
    return { ok: true as const };
  });
  // A file a panel's server kept, on the captain's press in that panel's page
  // (docs/personal-panels.md, "Files a panel shows"): viewed and saved as a
  // card's file is, each byte through `inf:plugins:kept-file`.
  handleInvoke("inf:plugins:view-kept-file", rendererSource, (_event, panelId, fileId) =>
    fileViews.openKept(panelId, fileId),
  );
  handleInvoke("inf:plugins:save-kept-file", rendererSource, (_event, panelId, fileId) =>
    saveIntoDownloads({
      folder: app.getPath("downloads"),
      read: (offset) => shell.dispatch("inf:plugins:kept-file", [panelId, fileId, offset]),
      mark: markDownload,
    }),
  );
  // Save all: every file of the card into one new folder in Downloads, named for the task.
  handleInvoke("inf:cards:save-files", rendererSource, async (_event, cardId, fileIds, name) => {
    const files: Parameters<SavedCardFileStore["remember"]>[1] = [];
    const batch = await saveAllIntoDownloads({
      folder: app.getPath("downloads"),
      name,
      mark: markDownload,
      onSaved: (id, file) => files.push({ id, ...file }),
      files: fileIds.map((fileId) => ({
        id: fileId,
        read: (offset: number) => shell.dispatch("inf:cards:file", [cardId, fileId, offset]),
      })),
    });
    await savedCardFiles.remember(
      cardId,
      files.map((file) => ({ ...file, folder: batch.savedAs })),
      {
        ...batch,
        ids: fileIds,
      },
    );
    return batch;
  });
  // Save all on a task's Files tab: every listed file of the task's cards into
  // one new folder in Downloads, named for the task. Each file it saved also
  // reads as saved on its own card, as a card's own Save all does.
  handleInvoke("inf:cards:save-task-files", rendererSource, async (_event, taskId, refs, name) => {
    const saved = new Map<string, CardFileSaved>();
    const batch = await saveAllIntoDownloads({
      folder: app.getPath("downloads"),
      name,
      mark: markDownload,
      onSaved: (key, file) => saved.set(key, file),
      files: refs.map((ref) => ({
        id: taskFileKey(ref),
        read: (offset: number) =>
          shell.dispatch("inf:cards:file", [ref.cardId, ref.fileId, offset]),
      })),
    });
    const byCard = new Map<string, Parameters<SavedCardFileStore["remember"]>[1]>();
    for (const ref of refs) {
      const file = saved.get(taskFileKey(ref));
      if (!file) continue;
      const files = byCard.get(ref.cardId) ?? [];
      files.push({ id: ref.fileId, ...file, folder: batch.savedAs });
      byCard.set(ref.cardId, files);
    }
    for (const [cardId, files] of byCard) await savedCardFiles.remember(cardId, files);
    await savedCardFiles.rememberTask(taskId, { ...batch, ids: refs.map(taskFileKey) });
    return batch;
  });
  handleInvoke("inf:cards:saved-task-files", rendererSource, (_event, taskId, refs) =>
    savedCardFiles.taskSnapshot(taskId, refs.map(taskFileKey)),
  );
  handleInvoke("inf:cards:open-task-folder", rendererSource, (_event, taskId) =>
    savedCardFiles.openTask(taskId, systemShell),
  );
  handleInvoke("inf:cards:saved-files", rendererSource, (_event, cardId, fileIds) =>
    savedCardFiles.snapshot(cardId, fileIds),
  );
  handleInvoke("inf:cards:open-saved-file", rendererSource, (_event, cardId, fileId) =>
    savedCardFiles.open(cardId, fileId, systemShell),
  );

  // Metadata only, chosen by the captain in the trusted window. No value or recovery key enters this export.
  handleInvoke("inf:secrets:export", rendererSource, async (event) => {
    const history = await shell.dispatch("inf:secrets:history", []);
    if (history === null) return { saved: false };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const options = {
      title: m.secretsHistoryExportTitle(),
      defaultPath: "secrets-history.json",
      buttonLabel: m.dialogExport(),
      filters: [{ name: "JSON", extensions: ["json"] }],
    };
    const picked = owner
      ? await dialog.showSaveDialog(owner, options)
      : await dialog.showSaveDialog(options);
    if (picked.canceled || !picked.filePath) return { saved: false };
    await writePrivateFile(picked.filePath, history);
    return { saved: true };
  });

  // Wrapped's Save picture: the save sheet on the asking window, opened in
  // Downloads with the suggested name; the window's PNG is checked before it
  // is written where the person chose.
  handleInvoke("inf:app:save-picture", rendererSource, async (event, name, png) => {
    const file = await pictureFile({ png }, () =>
      Promise.reject(new Error("Only a PNG saves here.")),
    );
    const owner = BrowserWindow.fromWebContents(event.sender);
    const options = {
      defaultPath: join(app.getPath("downloads"), `${name.replace(/[\\/:]/g, "-")}.png`),
      filters: [{ name: "PNG", extensions: ["png"] }],
    };
    const picked = owner
      ? await dialog.showSaveDialog(owner, options)
      : await dialog.showSaveDialog(options);
    if (picked.canceled || !picked.filePath) return null;
    await writeFile(picked.filePath, file.data);
    await markDownload(picked.filePath);
    return { savedAs: basename(picked.filePath) };
  });

  // The system's folder picker (where new projects go, Settings -> Projects):
  // a sheet on the asking window that only answers the chosen path. Saving
  // the pick is the core's, through its own channel.
  handleInvoke("inf:app:choose-folder", rendererSource, async (event, startAt) => {
    const options: OpenDialogOptions = {
      properties: ["openDirectory", "createDirectory"],
      buttonLabel: m.dialogChoose(),
      ...(startAt ? { defaultPath: startAt } : {}),
    };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const picked = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  });

  // The system's picker for one file, such as the connection file (Settings ->
  // Intelligence): it only answers the chosen path; the core reads the file.
  handleInvoke("inf:app:choose-file", rendererSource, async (event, startAt) => {
    const options: OpenDialogOptions = {
      properties: ["openFile"],
      buttonLabel: m.dialogChoose(),
      ...(startAt ? { defaultPath: startAt } : {}),
    };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const picked = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  });

  // A dropped File's place on disk (docs/composer.md, "Files"): the preload
  // read the path from the File itself; this only says what it is, without
  // following a link, and reads nothing.
  handleInvoke("inf:files:inspect", rendererSource, (_event, path) => inspectPath(path));

  // The system's file picker for the composer: any file, several at once.
  // Each pick is read here under the attachment rules (regular files only,
  // never through a link, bounded) and an unsupported format comes back as
  // its path alone. Cancelling answers null and changes nothing.
  handleInvoke("inf:files:choose", rendererSource, async (event) => {
    const options: OpenDialogOptions = {
      properties: ["openFile", "multiSelections"],
      buttonLabel: m.dialogAdd(),
    };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const picked = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options);
    if (picked.canceled || picked.filePaths.length === 0) return null;
    const chosen = [];
    for (const path of picked.filePaths.slice(0, CHOSEN_FILES_MAX)) {
      chosen.push(await importChosenFile(path));
    }
    return chosen;
  });

  // The frame vehicle (docs/ui-plugins.md, phase 1): the shell serves a
  // template document over its own scheme; the registry is the shell's.
  // A page that goes leaves no mount behind: the card overlay's goes after
  // every summon, and the mounts it held would count against the window's cap.
  const mountsOf = new WeakMap<WebContents, Set<string>>();
  const heldBy = (sender: WebContents, mountId: string) => {
    let held = mountsOf.get(sender);
    if (!held) {
      const mine = new Set<string>();
      held = mine;
      mountsOf.set(sender, mine);
      sender.once("destroyed", () => {
        for (const id of mine) frameMounts.unmount(id);
      });
    }
    held.add(mountId);
  };
  handleInvoke("inf:frames:mount", rendererSource, async (event, request) => {
    const mount =
      request.kind === "panel"
        ? await frameMounts.mountPanel(request)
        : request.kind === "card"
          ? await frameMounts.mountCard(request)
          : frameMounts.mount(request);
    if ("mountId" in mount) heldBy(event.sender, mount.mountId);
    return mount;
  });

  handleInvoke("inf:frames:unmount", rendererSource, (event, mountId) => {
    frameMounts.unmount(mountId);
    mountsOf.get(event.sender)?.delete(mountId);
    return { ok: true as const };
  });

  handleInvoke("inf:frames:alive", rendererSource, () => ({ ok: true as const }));

  handleInvoke("inf:frames:focused", rendererSource, (event) => focusedFrameName(event.sender));

  // A card's camera and microphone, opened by the window whose Allow was pressed (../capture.ts).
  handleInvoke("inf:capture:begin", rendererSource, (event, kinds) =>
    captures.begin(event.sender, captorOf(event.sender), kinds),
  );
  handleInvoke("inf:capture:end", rendererSource, (event) => {
    captures.end(event.sender);
    return { ok: true as const };
  });

  // Whether macOS lets this app use the microphone, for the line under the
  // input (docs/composer.md, "Voice"); reading it never asks. Only the
  // speaking computer remembers the first hold with dictation on.
  handleInvoke("inf:voice:mic-access", rendererSource, () => {
    if (shell.dictationEnabled())
      void shell.dispatch("inf:voice:primed", []).catch(() => {
        // Asked again with the next reading.
      });
    return { access: micAccess() };
  });
  handleInvoke("inf:cards:take-notified", rendererSource, () => ({
    cardId: takeNotifiedCard(),
  }));
  handleInvoke("inf:voice:open-mic-settings", rendererSource, async () => {
    await host.openExternal(micSettingsUrl());
    return { ok: true as const };
  });
  // Where this computer transcribes (docs/architecture.md section 8, "Where
  // speech runs"). Where the voice helper does, a recording reaches it from
  // the window through here, in memory only (D-13).
  handleInvoke("inf:voice:recognizer", rendererSource, async () => ({
    where: await voice.place(),
  }));
  handleInvoke("inf:voice:window-failure", rendererSource, (_event, failure) => {
    // i18n-exempt: a voice log line, never shown to a person
    voice.log(`The window's ${failure.request} failed: ${failure.message}`);
    return { ok: true as const };
  });
  handleInvoke("inf:voice:warm-up", rendererSource, async () => {
    await voice.helper.warmUp();
    return { ok: true as const };
  });
  handleInvoke("inf:voice:transcribe", rendererSource, async (_event, audio) => {
    try {
      return { text: await voice.helper.transcribe(audio) };
    } catch (error) {
      // A reason the window words itself crosses as a typed answer, since an
      // invoke's rejection reaches the window as words alone.
      if (error instanceof RecognizerError && error.failure) return { failure: error.failure };
      throw error;
    }
  });
}
