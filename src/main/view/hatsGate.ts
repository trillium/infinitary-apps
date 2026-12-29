import { contractChange, listsChange } from "@core/connection/contractChanges";
import * as m from "@shared/i18n/messages.generated";

/** The Cursorless hats row a window reads and saves (`hats-settings.md`). */
const HATS_SETTINGS = contractChange("hats-settings");
/** The switch for typing at the cursor in an input box, a row of its own (`hats-type-at-cursor.md`). */
const HATS_TYPE_AT_CURSOR = contractChange("hats-type-at-cursor");
/** Hat stability in the hats row (`hats-stability.md`). */
const HATS_STABILITY = contractChange("hats-stability");
/** The Cursorless cheatsheet page's address, a row beside the hats row (`cursorless-cheatsheet-page.md`). */
const CURSORLESS_CHEATSHEET_PAGE = contractChange("cursorless-cheatsheet-page");
/** Cursorless's word separators, a row beside the hats row (`cursorless-engine-settings.md`). */
const CURSORLESS_ENGINE_SETTINGS = contractChange("cursorless-engine-settings");

const NEEDS: ReadonlyMap<string, ReturnType<typeof contractChange>> = new Map([
  ["inf:settings:hats:get", HATS_SETTINGS],
  ["inf:settings:hats:set", HATS_SETTINGS],
  ["inf:settings:type-at-cursor:get", HATS_TYPE_AT_CURSOR],
  ["inf:settings:type-at-cursor:set", HATS_TYPE_AT_CURSOR],
]);

const CHEATSHEET_CHANNELS: ReadonlySet<string> = new Set(
  ["get", "set"].map((verb) => `inf:settings:cursorless-cheatsheet-page:${verb}`),
);

const ENGINE_CHANNELS: ReadonlySet<string> = new Set(
  ["get", "set"].map((verb) => `inf:settings:cursorless-engine:${verb}`),
);

/**
 * The words a window throws instead of sending a Cursorless settings request
 * the first mate cannot answer, or undefined when it can. The one gate for these
 * requests: a window's invoke path calls it and nothing else checks them.
 */
export function cursorlessSettingsRefusal(
  channel: string,
  args: readonly unknown[],
  homeChanges: Parameters<typeof listsChange>[0],
  homeName: () => string,
): string | undefined {
  const need = NEEDS.get(channel);
  if (need !== undefined && !listsChange(homeChanges, need))
    return m.viewHatsUpdateThere({ mac: homeName() });
  // A first mate without hat stability reads a saved hats row strictly, so a row carrying it is not sent.
  if (
    channel === "inf:settings:hats:set" &&
    typeof args[0] === "object" &&
    args[0] !== null &&
    "stability" in args[0] &&
    !listsChange(homeChanges, HATS_STABILITY)
  )
    return m.viewHatsUpdateThere({ mac: homeName() });
  if (CHEATSHEET_CHANNELS.has(channel) && !listsChange(homeChanges, CURSORLESS_CHEATSHEET_PAGE))
    return m.viewCheatsheetUpdateThere({ mac: homeName() });
  if (ENGINE_CHANNELS.has(channel) && !listsChange(homeChanges, CURSORLESS_ENGINE_SETTINGS))
    return m.viewCursorlessEngineUpdateThere({ mac: homeName() });
  return undefined;
}
