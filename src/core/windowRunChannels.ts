import type { ShellEffect } from "@shared/cards";
import { CONNECTOR_EVERY_BUTTON } from "@shared/connector";
import { isPhoneSystem } from "@shared/deviceNames";
import { deviceNamed } from "@shared/devices";
import { ADMIN_HOST_ACTS, type HostAct } from "@shared/fork_hostActs";
import { asksView, isScreenMoveCommand, SCREEN_MOVES } from "@shared/fork_screenMoves";
import { SCREEN_VIEW } from "@shared/fork_screenView";
import { isPageScreenId, PAGE_SCREENS } from "@shared/screens";
import {
  BROWSER_SCREEN,
  HERE_SCREEN,
  IPHONE_SCREEN,
  PHONE_SCREEN_PREFIX,
  WINDOW_RUN_PHONE_CHANGE,
  WINDOW_RUN_SCREENS_CHANGE,
  WINDOW_RUN_WORDS,
  WINDOW_SCREEN_PREFIX,
  type WindowRunResult,
  windowCommandsSchema,
  windowRunRefusal,
  windowRunResultSchema,
  windowTargetOf,
} from "@shared/windowRun";
import { LOCAL_CLIENT } from "./connection/connection";
import { contractChange } from "./connection/contractChanges";
import type { PageRuns } from "./fork_pageRuns";
import { NoWindow, type ViewWindows } from "./viewWindows";

/** A window that takes a run for one window by its id (`page-screens.md`). */
const PAGE_SCREENS_CHANGE = contractChange(PAGE_SCREENS);

/** A window that takes a screen move: `place` and `pinned` in its report, and the `screen.*` commands (`screen-moves.md`). */
const SCREEN_MOVES_CHANGE = contractChange(SCREEN_MOVES);

/** A screen that takes a size and a picture in a `show` move (`screen-view.md`). */
const SCREEN_VIEW_CHANGE = contractChange(SCREEN_VIEW);

/** A window that takes a run for a target or another screen (`window-run-screens.md`); a phone is asked by `WINDOW_RUN_PHONE`. */
export const WINDOW_RUN_SCREENS = contractChange(WINDOW_RUN_SCREENS_CHANGE);

/** A window that takes what a connected program's press opens (`connector-every-button.md`). */
const PRESS_OPENS = contractChange(CONNECTOR_EVERY_BUTTON);

/** A window that answers an act of its own program for an admin program (`admin-host-acts.md`). */
const HOST_ACTS_CHANGE = contractChange(ADMIN_HOST_ACTS);

/** A phone that takes a run for the commands its screens have (`window-run-phone.md`). */
export const WINDOW_RUN_PHONE = contractChange(WINDOW_RUN_PHONE_CHANGE);

/** A computer or phone the first mate is connected to, as a screen names one. */
export type ScreenDevice = { id: string; name: string; ownName?: string; system?: string };

/** Where one run or list goes: a window's device, and what it is called in words. */
export type Screen = {
  device: { deviceId: string; name: string };
  /** What the screen is called in an answer: the word the caller gave. */
  label: string;
  /** The web view's page, or the page or window by its id, that the ask names. */
  forwardTo?: string;
  /** A phone, which is asked only when it lists `window-run-phone`. */
  phone?: true;
};

// i18n-exempt: names the window in an error a terminal command prints
const THIS_WINDOW = { deviceId: LOCAL_CLIENT, name: "this computer" };

export class UnknownScreen extends Error {}

/** A screen the first mate keeps, as a run finds it by its id: what it is, its name and the paired device it is on. */
export type KnownScreen = {
  kind: "window" | "phone" | "browser";
  on: string;
  device: string | undefined;
};

/**
 * The screen a run or list names (docs/keyboard.md, "From outside the
 * window"): none or `here` is this computer's window, `browser` the web view
 * this computer serves, answered where it is served, `iphone` the one iPhone or iPad and
 * `phone:<name>` a named phone, a `page-` or `window-` id or a phone's own the screen of that id,
 * anything else a computer by its name. A word
 * that names no connected one is a mistake of the caller's, not a closed
 * screen.
 */
export function resolveScreen(
  on: string | undefined,
  devices: readonly ScreenDevice[],
  ownName: string,
  known?: (screen: string) => KnownScreen | undefined,
): Screen {
  const word = (on ?? HERE_SCREEN).trim();
  const lower = word.toLowerCase();
  if (isPageScreenId(word) || word.startsWith(WINDOW_SCREEN_PREFIX)) {
    const found = known?.(word);
    const wants = isPageScreenId(word) ? "browser" : "window";
    if (found?.kind !== wants) throw new UnknownScreen(WINDOW_RUN_WORDS.noScreen(word));
    // A screen that reported over another computer's connection is asked there: a window by its
    // id, a page through the window that serves its web view. One this process serves is its own.
    const device =
      found.device === undefined ? THIS_WINDOW : { deviceId: found.device, name: found.on };
    return { device, label: word, forwardTo: word };
  }
  const kept = known?.(word);
  if (kept?.kind === "phone" && kept.device !== undefined)
    return { device: { deviceId: kept.device, name: kept.on }, label: word, phone: true };
  // i18n-exempt: names a screen in an answer a terminal command prints
  if (lower === HERE_SCREEN) return { device: THIS_WINDOW, label: "this computer" };
  if (lower === BROWSER_SCREEN)
    // i18n-exempt: names a screen in an answer a terminal command prints
    return { device: THIS_WINDOW, label: "a browser", forwardTo: BROWSER_SCREEN };
  const phones = devices.filter((device) => isPhoneSystem(device.system));
  if (lower === IPHONE_SCREEN) {
    const iphones = phones.filter((device) => device.system === "ios");
    const [only, ...others] = iphones;
    if (only && others.length === 0)
      return { device: { deviceId: only.id, name: only.name }, label: IPHONE_SCREEN, phone: true };
    if (others.length > 0) throw new UnknownScreen(WINDOW_RUN_WORDS.severalPhones(word));
    return { device: { deviceId: "", name: IPHONE_SCREEN }, label: IPHONE_SCREEN };
  }
  if (lower.startsWith(PHONE_SCREEN_PREFIX)) {
    const named = onlyNamed(phones, word.slice(PHONE_SCREEN_PREFIX.length), word);
    return { device: { deviceId: named.id, name: named.name }, label: word, phone: true };
  }
  if (lower === ownName.toLowerCase()) return { device: THIS_WINDOW, label: word };
  const computers = devices.filter((device) => !isPhoneSystem(device.system));
  const computer = onlyNamed(computers, word, word);
  return { device: { deviceId: computer.id, name: computer.name }, label: word };
}

/** The one device a name selects, by the name it shows or its own (`deviceNamed`). */
function onlyNamed(devices: readonly ScreenDevice[], name: string, word: string): ScreenDevice {
  const named = devices.filter((device) => deviceNamed(device, name));
  const [only] = named;
  if (named.length > 1) throw new UnknownScreen(WINDOW_RUN_WORDS.severalNamed(word));
  if (!only) throw new UnknownScreen(WINDOW_RUN_WORDS.noScreen(word));
  return only;
}

/** Why a screen was not reached, in words, or null when the error is another's. */
function notReached(error: unknown, screen: Screen): string | null {
  if (error instanceof NoWindow) return WINDOW_RUN_WORDS.notReached(screen.label);
  if (
    error instanceof Error &&
    (error.message === WINDOW_RUN_WORDS.noPage || error.message === WINDOW_RUN_WORDS.noBrowser)
  )
    return WINDOW_RUN_WORDS.notOpen(screen.label);
  return null;
}

/**
 * What handing an effect to one window came to. `unsure` marks a window that
 * was there but whose answer never came (or came broken), so the effect may
 * have run: a caller must not repeat it or file a card that would.
 */
export type OpenedWindow = WindowRunResult & { unsure?: true };

/** Hands an effect to one window: the answer says whether a window took it. */
export type OpenWindow = (
  device: { deviceId: string; name: string },
  effect: ShellEffect | null,
  /** An act of that window's own program, which only a window listing the change is asked. */
  host?: HostAct,
) => Promise<OpenedWindow>;

/**
 * Asks one window to open what a button would, or with a null effect whether
 * one is there to take it. Every failure is an answer in words, since by the
 * time an effect is handed on its press has run and cannot be refused.
 */
export function openWindowOn(viewWindows: ViewWindows): OpenWindow {
  return async (device, effect, host) => {
    const screen = { device, label: device.name };
    try {
      const { result } = await viewWindows.ask(
        device,
        "inf:window:open",
        host ? [effect, host] : [effect],
        undefined,
        { change: host ? HOST_ACTS_CHANGE : PRESS_OPENS },
      );
      return windowRunResultSchema.parse(result);
    } catch (error) {
      const words = notReached(error, screen);
      if (words !== null) return { ran: false, why: "closed", message: words };
      return {
        ran: false,
        unsure: true,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  };
}

/** What a connected program's press opens, handed to the window on this computer. */
export function openHere(viewWindows: ViewWindows) {
  const open = openWindowOn(viewWindows);
  return (effect: ShellEffect | null) => open(THIS_WINDOW, effect);
}

/**
 * Fork: an act of a window's own program, asked of the window on this
 * computer or, by its device, of a computer that controls this first mate.
 */
export function hostActOn(viewWindows: ViewWindows) {
  const open = openWindowOn(viewWindows);
  return (host: HostAct, device?: { deviceId: string; name: string }) =>
    open(device ?? THIS_WINDOW, null, host);
}

/**
 * The words a window is asked, from the run's own: no more than the caller
 * named, since a window that lists no `window-run-screens` is never asked a
 * word past the command and its front. The window's own screen is `here`.
 */
function askedWords(
  command: string,
  front: boolean | undefined,
  screen: Screen,
  target: string | undefined,
  dry?: boolean,
): unknown[] {
  const on = screen.forwardTo ?? HERE_SCREEN;
  if (dry === true) return [command, front === true, on, target, true];
  if (target !== undefined) return [command, front === true, on, target];
  if (on !== HERE_SCREEN) return [command, front === true, on];
  return front === true ? [command, true] : [command];
}

/**
 * Runs or lists a window command on a screen from outside
 * (docs/keyboard.md, "From outside the window"): a window ask to that
 * screen's window, this computer's by default, another computer's or an
 * iPhone's, or for a page on this computer an answer from the process that
 * serves the web view. A screen with no live connection is
 * answered at once, never after the wait. The refusal that needs only the
 * catalog is said before any screen is asked.
 */
export function windowRunChannels(
  viewWindows: ViewWindows,
  screens: {
    devices: () => readonly ScreenDevice[];
    ownName: () => string;
    /** The screen the first mate keeps under an id, for a run that names one. */
    known?: (screen: string) => KnownScreen | undefined;
    /** Answers a run for a page in the process that serves the web view; none where this process serves none. */
    pages?: () => PageRuns | null;
  },
) {
  const screenOf = (on: string | undefined) =>
    resolveScreen(on, screens.devices(), screens.ownName(), screens.known);
  // A page, or the browser, on this computer is answered where the web view is served; one that
  // reported over another computer's connection is asked of the window there.
  const pageRuns = (screen: Screen): PageRuns | null =>
    screen.forwardTo !== undefined &&
    !screen.forwardTo.startsWith(WINDOW_SCREEN_PREFIX) &&
    screen.device.deviceId === LOCAL_CLIENT
      ? (screens.pages?.() ?? null)
      : null;
  // This computer's own window is asked with no change; a window or page named by its id only if it lists
  // `page-screens`, another computer's window only if it lists `window-run-screens`, a phone only if it lists `window-run-phone`;
  // a screen move on another computer's window or phone, only if it lists `screen-moves`, and one that sizes or opens a
  // picture, `screen-view`.
  const options = (screen: Screen, command?: string, target?: string) =>
    command !== undefined && isScreenMoveCommand(command) && screen.device.deviceId !== LOCAL_CLIENT
      ? { change: asksView(target) ? SCREEN_VIEW_CHANGE : SCREEN_MOVES_CHANGE }
      : screen.forwardTo !== undefined &&
          (isPageScreenId(screen.forwardTo) || screen.forwardTo.startsWith(WINDOW_SCREEN_PREFIX))
        ? { change: PAGE_SCREENS_CHANGE }
        : screen.device.deviceId === LOCAL_CLIENT
          ? {}
          : { change: screen.phone ? WINDOW_RUN_PHONE : WINDOW_RUN_SCREENS };
  return {
    "inf:window:run": async (
      command: string,
      front?: boolean,
      on?: string,
      target?: string,
      dry?: boolean,
    ): Promise<WindowRunResult> => {
      const refusal = windowRunRefusal(command);
      if (refusal) return { ran: false, why: "unknown", message: refusal };
      if (
        target !== undefined &&
        windowTargetOf(command) === undefined &&
        !isScreenMoveCommand(command)
      )
        return { ran: false, why: "unknown", message: WINDOW_RUN_WORDS.takesNoTarget(command) };
      let screen: Screen;
      try {
        screen = screenOf(on);
      } catch (error) {
        if (error instanceof UnknownScreen)
          return { ran: false, why: "unknown", message: error.message };
        throw error;
      }
      if (screen.device.deviceId === "")
        return { ran: false, why: "closed", message: WINDOW_RUN_WORDS.notOpen(screen.label) };
      const served = pageRuns(screen);
      try {
        if (served && screen.forwardTo !== undefined)
          return windowRunResultSchema.parse(
            await served({
              kind: "run",
              command,
              screen: screen.forwardTo,
              ...(front === true ? { front: true } : {}),
              ...(target !== undefined ? { target } : {}),
              ...(dry === true ? { dry: true } : {}),
            }),
          );
        const { result } = await viewWindows.ask(
          screen.device,
          "inf:window:run",
          askedWords(command, front, screen, target, dry),
          undefined,
          options(screen, command, target),
        );
        return windowRunResultSchema.parse(result);
      } catch (error) {
        const words = notReached(error, screen);
        if (words !== null) return { ran: false, why: "closed", message: words };
        throw error;
      }
    },
    "inf:window:commands": async (on?: string) => {
      let screen: Screen;
      try {
        screen = screenOf(on);
      } catch (error) {
        if (error instanceof UnknownScreen) return { commands: [], unknownScreen: error.message };
        throw error;
      }
      if (screen.device.deviceId === "") throw new Error(WINDOW_RUN_WORDS.notOpen(screen.label));
      const served = pageRuns(screen);
      try {
        if (served && screen.forwardTo !== undefined)
          return windowCommandsSchema.parse(
            await served({ kind: "list", screen: screen.forwardTo }),
          );
        const { result } = await viewWindows.ask(
          screen.device,
          "inf:window:commands",
          screen.forwardTo ? [screen.forwardTo] : [],
          undefined,
          options(screen),
        );
        return windowCommandsSchema.parse(result);
      } catch (error) {
        const words = notReached(error, screen);
        if (words !== null) throw new Error(words);
        throw error;
      }
    },
  };
}
