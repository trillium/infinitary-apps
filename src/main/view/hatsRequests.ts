import { contractChange, listsChange } from "@core/connection/contractChanges";
import * as m from "@shared/i18n/messages.generated";

/** The Cursorless hats row a window reads and saves (`hats-settings.md`). */
const HATS_SETTINGS = contractChange("hats-settings");
/** The Cursorless cheatsheet page's address, a row beside the hats row (`cursorless-cheatsheet-page.md`). */
const CURSORLESS_CHEATSHEET_PAGE = contractChange("cursorless-cheatsheet-page");
/** Hat stability in that row (`hats-stability.md`). */
const HATS_STABILITY = contractChange("hats-stability");
/** Cursorless's word separators, a row beside the hats row (`cursorless-engine-settings.md`). */
const CURSORLESS_ENGINE_SETTINGS = contractChange("cursorless-engine-settings");

/** The requests of the Cursorless hats row. */
const HATS_CHANNELS: ReadonlySet<string> = new Set([
  "inf:settings:hats:get",
  "inf:settings:hats:set",
]);

// The cheatsheet page's address beside the hats row (`cursorless-cheatsheet-page.md`).
const CHEATSHEET_PAGE_CHANNELS: ReadonlySet<string> = new Set(
  ["get", "set"].map((verb) => `inf:settings:cursorless-cheatsheet-page:${verb}`),
);

// Word separators beside the hats row (`cursorless-engine-settings.md`).
const ENGINE_CHANNELS: ReadonlySet<string> = new Set(
  ["get", "set"].map((verb) => `inf:settings:cursorless-engine:${verb}`),
);

/**
 * The words a window shows instead of sending a Cursorless settings request
 * the home cannot answer, or undefined when it can.
 */
export function hatsRequestRefusal(
  channel: string,
  args: readonly unknown[],
  homeChanges: readonly string[] | null,
  homeName: () => string,
): string | undefined {
  // A home without the change has no hats row to read or save, so nothing is sent.
  if (HATS_CHANNELS.has(channel) && !listsChange(homeChanges, HATS_SETTINGS))
    return m.viewHatsUpdateThere({ mac: homeName() });
  if (
    CHEATSHEET_PAGE_CHANNELS.has(channel) &&
    !listsChange(homeChanges, CURSORLESS_CHEATSHEET_PAGE)
  )
    return m.viewCheatsheetUpdateThere({ mac: homeName() });
  if (ENGINE_CHANNELS.has(channel) && !listsChange(homeChanges, CURSORLESS_ENGINE_SETTINGS))
    return m.viewCursorlessEngineUpdateThere({ mac: homeName() });
  // A home without hat stability reads a saved hats row strictly, so a row carrying it is not sent.
  if (
    channel === "inf:settings:hats:set" &&
    typeof args[0] === "object" &&
    args[0] !== null &&
    "stability" in args[0] &&
    !listsChange(homeChanges, HATS_STABILITY)
  )
    return m.viewHatsUpdateThere({ mac: homeName() });
  return undefined;
}
