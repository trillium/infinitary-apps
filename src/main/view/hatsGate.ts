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
/** The empty-box hats' switch and answers in the hats row (`hats-empty-box-answers.md`). */
const HATS_EMPTY_BOX_ANSWERS = contractChange("hats-empty-box-answers");

/** Hats commands turning Cursorless on, a field of the separators' row (`hats-commands-turn-on.md`). */
const HATS_COMMANDS_TURN_ON = contractChange("hats-commands-turn-on");

/** The hats row's fields a first mate reads only with their change; one without it reads a saved row strictly. */
const ROW_FIELD_NEEDS: ReadonlyArray<readonly [string, ReturnType<typeof contractChange>]> = [
  ["stability", HATS_STABILITY],
  ["emptyBoxes", HATS_EMPTY_BOX_ANSWERS],
  ["noHintBox", HATS_EMPTY_BOX_ANSWERS],
  ["hatWrites", HATS_EMPTY_BOX_ANSWERS],
];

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
  if (hatsRowUnread(channel, args[0], homeChanges))
    return m.viewHatsUpdateThere({ mac: homeName() });
  if (CHEATSHEET_CHANNELS.has(channel) && !listsChange(homeChanges, CURSORLESS_CHEATSHEET_PAGE))
    return m.viewCheatsheetUpdateThere({ mac: homeName() });
  if (ENGINE_CHANNELS.has(channel) && !listsChange(homeChanges, CURSORLESS_ENGINE_SETTINGS))
    return m.viewCursorlessEngineUpdateThere({ mac: homeName() });
  if (turnOnUnread(channel, args[0], homeChanges))
    return m.viewHatsUpdateThere({ mac: homeName() });
  return undefined;
}

/** Whether a save carries the hats commands' switch to a first mate that would drop it unsaid. */
function turnOnUnread(
  channel: string,
  row: unknown,
  homeChanges: Parameters<typeof listsChange>[0],
): boolean {
  if (channel !== "inf:settings:cursorless-engine:set" || typeof row !== "object" || row === null)
    return false;
  return "hatsCommandsTurnOn" in row && !listsChange(homeChanges, HATS_COMMANDS_TURN_ON);
}

/** Whether a hats row to save carries a field the first mate cannot read, so nothing is sent. */
function hatsRowUnread(
  channel: string,
  row: unknown,
  homeChanges: Parameters<typeof listsChange>[0],
): boolean {
  if (channel !== "inf:settings:hats:set" || typeof row !== "object" || row === null) return false;
  return ROW_FIELD_NEEDS.some(([field, need]) => field in row && !listsChange(homeChanges, need));
}
