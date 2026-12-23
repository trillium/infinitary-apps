import { PANE_WORDS } from "@shared/hatsCommands";
import * as m from "@shared/i18n/messages.generated";
import { type PaneId, paneOfShape } from "@shared/paneShapes";
import { isWebViewPage } from "../webView/webViewPage";
import { swapPlainHats } from "./hatAllocator";
import { hatsView, rescanHats } from "./hatsState";
import { paneShapesOn, paneShown } from "./paneSwap";

/** Why a pane's shape cannot be swapped now, in words, or null when it can. */
export function paneSwapRefusal(pane: PaneId): string | null {
  const view = hatsView();
  if (!view.settings.enabled) return view.refused ?? m.refuseCursorlessIsOff();
  if (isWebViewPage()) return m.refuseHatsInBrowserPage();
  if (!paneShapesOn()) return m.refuseHatsPaneShapesOff();
  if (!view.showing) return m.refuseHatsAreHidden();
  return paneShown(pane) ? null : m.refuseHatsPaneNotShown({ pane: PANE_WORDS[pane]() });
}

/** Swaps the plain hats with the pane's and measures the window again, so the next phrase names the hats as drawn. */
export async function runPaneSwap(pane: PaneId): Promise<void> {
  swapPlainHats(pane);
  await rescanHats(false);
}

/** The pane a Talon request's shape names, or null when no pane wears that shape. */
export function paneOfRequest(shape: unknown): PaneId | null {
  return typeof shape === "string" ? paneOfShape(shape) : null;
}
