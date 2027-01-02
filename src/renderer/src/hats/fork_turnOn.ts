import { useShellStore } from "../app/store";
import { sayInWindow } from "../settings/useSettingSave";
import { hatsView, saveHats, toggleHats } from "./hatsState";

/**
 * Saves Cursorless on. A save the home refused says why in the window's own
 * line, since the hats' status line is not drawn while Cursorless is off, and
 * nothing more runs.
 */
async function turnCursorlessOn(): Promise<boolean> {
  try {
    await saveHats({ ...hatsView().settings, enabled: true });
    return true;
  } catch (error) {
    sayInWindow(error instanceof Error ? error.message : String(error));
    return false;
  }
}

/**
 * Show or hide hats (docs/hats.md). While Cursorless is off no hat shows, so
 * the command means show, whatever Show hats at start says.
 */
export async function showOrHideHats(): Promise<void> {
  if (hatsView().settings.enabled) toggleHats();
  else if (await turnCursorlessOn()) toggleHats(true);
}

/**
 * Turn line height for hats on or off (docs/hats.md). While Cursorless is off
 * no line is spaced, so the command means on, even where the setting is saved
 * on already: a flip there would turn off what the person asked to see.
 */
export async function turnLineHeightForHats(): Promise<void> {
  const { hatsLineHeight, setHatsLineHeight } = useShellStore.getState();
  if (hatsView().settings.enabled) setHatsLineHeight(!hatsLineHeight);
  else if ((await turnCursorlessOn()) && !hatsLineHeight) setHatsLineHeight(true);
}
