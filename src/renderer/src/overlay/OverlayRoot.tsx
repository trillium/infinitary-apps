import { currentLanguage, onLanguageChange } from "@shared/i18n/current";
import { useSyncExternalStore } from "react";
import { useAnonMode } from "../fork_anon/useAnonMode";
import { CardOverlay } from "./CardOverlay";

/** The overlay, drawn in the page's language, as `LanguageRoot` draws the window. */
export function OverlayRoot() {
  const language = useSyncExternalStore(onLanguageChange, currentLanguage);
  // The overlay floats over other apps, so a screenshot of the screen shows its card too.
  useAnonMode();
  return <CardOverlay key={language} />;
}
