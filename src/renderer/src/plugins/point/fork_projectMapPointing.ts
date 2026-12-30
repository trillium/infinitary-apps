import { useShellStore } from "../../app/store";
import { emitNamedCard } from "../panelCards";
import { beginPointing } from "./settingsPlace";

/**
 * The first mate's `show-project-map` in this window (docs/project-stages.md,
 * "Asking the first mate"): the task board comes to the front of the stack
 * on its Map view, on one project when the ask named one, as the Show the
 * project map command puts it up. Nothing is stored, and the keyboard stays
 * where the captain has it.
 */

/** The Tasks panel and its board card (src/panels/now/manifest.json). */
const TASKS_PANEL = "now";
const BOARD_CARD = "board";

/** Puts the task board up on its Map view; answers whether the board was there to put up. */
export function openProjectMap(projectId: string | undefined): boolean {
  beginPointing();
  const shell = useShellStore.getState();
  if (shell.view !== "home") shell.setView("home");
  return (
    emitNamedCard(TASKS_PANEL, BOARD_CARD, {
      focus: "map",
      ...(projectId ? { project: projectId } : {}),
    }) !== null
  );
}

/** Hears the home's pointing for as long as the window's panels run; the answer stops it. */
export function startProjectMapPointing(): () => void {
  return window.infinitary.events.on((event) => {
    if (event.type === "project_map_shown") openProjectMap(event.projectId);
  });
}
