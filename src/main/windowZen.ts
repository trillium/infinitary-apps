import { hostPlatform } from "@core/platform";
import { ACTIONS } from "@shared/actions";
import type { ShellPreferences } from "@shared/preferences";
import type { BrowserWindow } from "electron";
import type { SizeDoor } from "./windowSize";

/**
 * Where Zen mode's state comes from and goes back to: the window's own
 * preferences and the one door a choice is written through (./windowSize.ts),
 * so a window left in Zen by the system leaves it in the saved look too.
 */
export type ZenDoor = SizeDoor & {
  preferences: Pick<SizeDoor["preferences"], "get"> & {
    subscribe: (listener: (value: ShellPreferences) => void) => () => void;
  };
};

/** The parts of a window Zen mode drives, so a stand-in can take its place in a test. */
export type ZenWindow = Pick<
  BrowserWindow,
  | "setSimpleFullScreen"
  | "isSimpleFullScreen"
  | "setFullScreen"
  | "isFullScreen"
  | "isDestroyed"
  | "on"
  | "once"
>;

/** Whether this window should be in Zen: the mode is offered and the window was left in it. */
export function zenWanted(preferences: ShellPreferences): boolean {
  const { zen, zenOffered } = preferences.appearance;
  return (zenOffered ?? true) && (zen ?? false);
}

/**
 * Builds the app menu again when its Zen item reads differently: greyed out
 * while the mode is not offered, and named Enter or Leave from the window's state.
 */
export function followZenInMenu(preferences: ZenDoor["preferences"], rebuild: () => void): void {
  const inMenu = (value: ShellPreferences) =>
    `${value.appearance.zenOffered ?? true}:${zenWanted(value)}`;
  let drawn = inMenu(preferences.get());
  preferences.subscribe((value) => {
    const state = inMenu(value);
    if (state === drawn) return;
    drawn = state;
    rebuild();
  });
}

/**
 * Zen mode takes the whole screen (docs/renderer.md, "Zen mode"): a Mac's
 * simple full screen, which stays on the desktop the window is on, and the
 * system's full screen on Linux and Windows. Applied before first paint and
 * whenever the saved look changes, as Size is (`followWindowSize`). Leaving
 * full screen the system's way, with the window's own key or button, leaves
 * Zen and saves that.
 */
export function followWindowZen(
  win: ZenWindow,
  door: ZenDoor,
  platform: NodeJS.Platform = hostPlatform(),
): void {
  const simple = platform === "darwin";
  const inFullScreen = () => (simple ? win.isSimpleFullScreen() : win.isFullScreen());
  // The state this window was last asked for, so the leave its own request causes is not the system's.
  let asked: boolean | undefined;
  const apply = () => {
    if (win.isDestroyed()) return;
    const wanted = zenWanted(door.preferences.get());
    if (wanted === inFullScreen()) return;
    // A Mac's simple full screen raises no enter or leave event, so there is no leave to tell apart.
    if (!simple) asked = wanted;
    if (simple) win.setSimpleFullScreen(wanted);
    else win.setFullScreen(wanted);
  };
  const leftBySystem = () => {
    if (asked === false) {
      asked = undefined;
      return;
    }
    if (inFullScreen() || !zenWanted(door.preferences.get())) return;
    const line = ACTIONS["zen-mode"];
    if (!line.change) return;
    const appearance = door.preferences.get().appearance;
    void door
      .dispatch(
        line.change as "inf:settings:appearance:set",
        line.toRequest({ on: false }, appearance, (path) => path),
      )
      // A refused write (Infinitary still starting) leaves the saved look as it was; the next change starts over.
      .catch(() => {});
  };
  win.on("enter-full-screen", () => {
    if (asked === true) asked = undefined;
  });
  win.on("leave-full-screen", leftBySystem);
  apply();
  const unsubscribe = door.preferences.subscribe(apply);
  win.once("closed", unsubscribe);
}
