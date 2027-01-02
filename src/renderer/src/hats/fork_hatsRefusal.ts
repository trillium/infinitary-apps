import * as m from "@shared/i18n/messages.generated";
import { isWebViewPage } from "../webView/webViewPage";
import { cursorlessEngineView } from "./cursorlessEngineState";
import { hatsView } from "./hatsState";

/** Why hats cannot be taken with Cursorless off: a refused read says why in the core's words, and a read row that is off says so. */
export function hatsOffRefusal(): string | null {
  const view = hatsView();
  if (view.settings.enabled) return null;
  return view.refused ?? m.refuseCursorlessIsOff();
}

/**
 * Why Show or hide hats and Turn line height for hats on or off cannot run.
 * While Cursorless is off they turn it on, unless their switch is off
 * (docs/hats.md, "Hats commands turn Cursorless on"), once the saved row is
 * read: turning it on writes the whole row back.
 */
export function hatsRefusal(): string | null {
  if (isWebViewPage()) return m.refuseHatsInBrowserPage();
  const off = hatsOffRefusal();
  if (off === null || !hatsView().read) return off;
  return cursorlessEngineView().settings.hatsCommandsTurnOn === false ? off : null;
}
