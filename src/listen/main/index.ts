import { join } from "node:path";
import { captureLoginPath } from "@core/hostEnv";
import { appPathsFor } from "@core/paths";
import { settingFrom } from "@shared/envSettings";
import { currentLanguage } from "@shared/i18n/current";
import * as m from "@shared/i18n/messages.generated";
import { languageOverride, speakChoice, startLanguage } from "@shared/i18n/start";
import { RELEASE_USER_DATA_FOLDER } from "@shared/userDataFolders";
import { app, BrowserWindow, ipcMain, shell } from "electron";
import { LocalWindow } from "../../main/view/localWindow";
import {
  LISTEN_CHANNELS,
  type ListenContact,
  type ListenState,
  type ListenTheme,
} from "../shared/view";
import { ListenHome, listenActSchema } from "./home";
import { claudeCondense, Summaries } from "./summaries";

/**
 * Infinitary Listen's main process (docs/listen.md): a second, smaller
 * window onto the same first mate, which draws a card's figures and speaks
 * the rest. It reaches the first mate through the local door as Infinitary's
 * own window does, so it runs on the computer where the first mate lives.
 */

/** Listen's own folder: its kept summaries and its window's state, never the first mate's. */
const LISTEN_FOLDER = "infinitary-listen";

const env = process.env;
const appData = app.getPath("appData");
// A run from source may name another first mate's folder and its own, as tests do.
const homeFolder =
  settingFrom(env, "LISTEN_HOME")?.trim() || join(appData, RELEASE_USER_DATA_FOLDER);
const ownFolder = settingFrom(env, "LISTEN_DATA")?.trim() || join(appData, LISTEN_FOLDER);
app.setPath("userData", ownFolder);

let contact: ListenContact = "waiting";
let theme: ListenTheme = "dark";
let window: BrowserWindow | null = null;

const summaries = new Summaries(
  join(ownFolder, "summaries.json"),
  claudeCondense({
    scratch: join(ownFolder, "condense"),
    configDir: settingFrom(env, "LISTEN_CLAUDE_CONFIG")?.trim() || undefined,
  }),
);

function state(): ListenState {
  return { contact, cards: home.views(), language: currentLanguage(), theme };
}

function send(): void {
  if (window && !window.isDestroyed()) window.webContents.send(LISTEN_CHANNELS.state, state());
}

// The link is read only once it welcomes Listen, after both are made.
const home = new ListenHome(
  (channel, args) => link.dispatch(channel as never, args),
  summaries,
  currentLanguage,
);

const link = new LocalWindow({
  door: appPathsFor(homeFolder).localDoorDir,
  broadcast: (channel, payload) => {
    if (channel === "inf:cards" && home.take(payload)) send();
    // The captain's look, changed in any window, reaches Listen at once.
    if (channel === "inf:shell:preferences")
      void lookAt((payload as { appearance?: Look } | undefined)?.appearance).then(send);
  },
  onWelcome: () => void readAll(),
  onReload: () => void readAll(),
  onContact: (inReach) => {
    contact = inReach ? "linked" : "waiting";
    send();
  },
  onLost: () => {
    contact = "lost";
    send();
  },
});

let computer = currentLanguage();

type Look = { theme?: unknown; language?: string };

/** Takes the captain's light or dark look and language; a color theme stays the window's. */
async function lookAt(look: Look | undefined): Promise<void> {
  if (!look) return;
  theme = look.theme === "light" ? "light" : "dark";
  await speakChoice(look.language, computer);
}

/** Reads the stack and the captain's look, at each welcome. */
async function readAll(): Promise<void> {
  try {
    await lookAt((await link.dispatch("inf:settings:appearance:get", [])) as Look);
  } catch {
    // An older first mate without the look keeps Listen dark, in the computer's language.
  }
  try {
    await home.read();
  } catch {
    // The stack comes with the next push; the window says it is waiting meanwhile.
  }
  send();
}

function openWindow(): void {
  window = new BrowserWindow({
    width: 960,
    height: 720,
    minWidth: 480,
    minHeight: 360,
    title: m.listenTitle(),
    backgroundColor: "#0a0d14",
    show: false,
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  window.once("ready-to-show", () => window?.show());
  // Listen opens nothing itself: a link a figure names opens in the person's browser, never here.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.on("closed", () => {
    window = null;
  });
  const devServer = env.ELECTRON_RENDERER_URL;
  if (devServer && !app.isPackaged) void window.loadURL(devServer);
  else void window.loadFile(join(__dirname, "../renderer/index.html"));
}

ipcMain.on(LISTEN_CHANNELS.ready, () => send());
ipcMain.handle(LISTEN_CHANNELS.points, (_event, cardId: unknown) => home.points(String(cardId)));
ipcMain.handle(LISTEN_CHANNELS.figures, (_event, cardId: unknown) => home.figures(String(cardId)));
ipcMain.handle(LISTEN_CHANNELS.act, (_event, press: unknown) => {
  const read = listenActSchema.safeParse(press);
  return read.success ? home.act(read.data) : { refusal: m.listenSaysGone() };
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on("window-all-closed", () => {
    link.close();
    app.quit();
  });
  void app.whenReady().then(async () => {
    void captureLoginPath();
    computer = await startLanguage(
      app.getPreferredSystemLanguages(),
      languageOverride(env, app.isPackaged),
    );
    openWindow();
  });
}
