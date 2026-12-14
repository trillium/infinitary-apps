import { isPhoneSystem } from "@shared/deviceNames";
import {
  BROWSER_SCREEN,
  HERE_SCREEN,
  IPHONE_SCREEN,
  PHONE_SCREEN_PREFIX,
  WINDOW_RUN_SCREENS_CHANGE,
  WINDOW_RUN_WORDS,
  type WindowRunResult,
  windowCommandsSchema,
  windowRunRefusal,
  windowRunResultSchema,
  windowTargetOf,
} from "@shared/windowRun";
import { LOCAL_CLIENT } from "./connection/connection";
import { contractChange } from "./connection/contractChanges";
import { NoWindow, type ViewWindows } from "./viewWindows";

/** A window or phone that takes a run for a target or another screen (`window-run-screens.md`). */
export const WINDOW_RUN_SCREENS = contractChange(WINDOW_RUN_SCREENS_CHANGE);

/** A computer or phone the first mate is connected to, as a screen names one. */
export type ScreenDevice = { id: string; name: string; system?: string };

/** Where one run or list goes: a window's device, and what it is called in words. */
export type Screen = {
  device: { deviceId: string; name: string };
  /** What the screen is called in an answer: the word the caller gave. */
  label: string;
  /** The web view's page the window on this computer is asked to forward to. */
  forwardTo?: typeof BROWSER_SCREEN;
};

// i18n-exempt: names the window in an error a terminal command prints
const THIS_WINDOW = { deviceId: LOCAL_CLIENT, name: "this computer" };

export class UnknownScreen extends Error {}

/**
 * The screen a run or list names (docs/keyboard.md, "From outside the
 * window"): none or `here` is this computer's window, `browser` the web view
 * the window on this computer serves, `iphone` the one iPhone or iPad and
 * `phone:<name>` a named phone, anything else a computer by its name. A word
 * that names no connected one is a mistake of the caller's, not a closed
 * screen.
 */
export function resolveScreen(
  on: string | undefined,
  devices: readonly ScreenDevice[],
  ownName: string,
): Screen {
  const word = (on ?? HERE_SCREEN).trim();
  const lower = word.toLowerCase();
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
      return { device: { deviceId: only.id, name: only.name }, label: IPHONE_SCREEN };
    if (others.length > 0) throw new UnknownScreen(WINDOW_RUN_WORDS.severalPhones(word));
    return { device: { deviceId: "", name: IPHONE_SCREEN }, label: IPHONE_SCREEN };
  }
  if (lower.startsWith(PHONE_SCREEN_PREFIX)) {
    const name = lower.slice(PHONE_SCREEN_PREFIX.length);
    const named = phones.find((device) => device.name.toLowerCase() === name);
    if (!named) throw new UnknownScreen(WINDOW_RUN_WORDS.noScreen(word));
    return { device: { deviceId: named.id, name: named.name }, label: word };
  }
  if (lower === ownName.toLowerCase()) return { device: THIS_WINDOW, label: word };
  const computer = devices.find(
    (device) => !isPhoneSystem(device.system) && device.name.toLowerCase() === lower,
  );
  if (!computer) throw new UnknownScreen(WINDOW_RUN_WORDS.noScreen(word));
  return { device: { deviceId: computer.id, name: computer.name }, label: word };
}

/** Why a screen was not reached, in words, or null when the error is another's. */
function notReached(error: unknown, screen: Screen): string | null {
  if (screen.device.deviceId === "") return WINDOW_RUN_WORDS.notOpen(screen.label);
  if (error instanceof NoWindow) return WINDOW_RUN_WORDS.notReached(screen.label);
  if (error instanceof Error && error.message === WINDOW_RUN_WORDS.noPage)
    return WINDOW_RUN_WORDS.notOpen(screen.label);
  return null;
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
 * (docs/keyboard.md, "From outside the window"), as a window ask to that
 * screen's window: this computer's by default, another computer's, an
 * iPhone's or the web view's page. A screen with no live connection is
 * answered at once, never after the wait. The refusal that needs only the
 * catalog is said before any screen is asked.
 */
export function windowRunChannels(
  viewWindows: ViewWindows,
  screens: { devices: () => readonly ScreenDevice[]; ownName: () => string },
) {
  const screenOf = (on: string | undefined) =>
    resolveScreen(on, screens.devices(), screens.ownName());
  // Another computer's or a phone's window is asked only if it lists the change.
  const options = (screen: Screen) =>
    screen.device.deviceId === LOCAL_CLIENT ? {} : { change: WINDOW_RUN_SCREENS };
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
      if (target !== undefined && windowTargetOf(command) === undefined)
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
      try {
        const { result } = await viewWindows.ask(
          screen.device,
          "inf:window:run",
          askedWords(command, front, screen, target, dry),
          undefined,
          options(screen),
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
      try {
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
