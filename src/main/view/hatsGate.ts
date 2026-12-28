import { contractChange, listsChange } from "@core/connection/contractChanges";

/** The Cursorless hats row a window reads and saves (`hats-settings.md`). */
const HATS_SETTINGS = contractChange("hats-settings");
/** The switch for typing at the cursor in an input box, a row of its own (`hats-type-at-cursor.md`). */
const HATS_TYPE_AT_CURSOR = contractChange("hats-type-at-cursor");

const NEEDS: ReadonlyMap<string, ReturnType<typeof contractChange>> = new Map([
  ["inf:settings:hats:get", HATS_SETTINGS],
  ["inf:settings:hats:set", HATS_SETTINGS],
  ["inf:settings:type-at-cursor:get", HATS_TYPE_AT_CURSOR],
  ["inf:settings:type-at-cursor:set", HATS_TYPE_AT_CURSOR],
]);

/** Whether the request is one a home without its change cannot answer, so nothing is sent. */
export function hatsChangeMissing(
  channel: string,
  homeChanges: Parameters<typeof listsChange>[0],
): boolean {
  const need = NEEDS.get(channel);
  return need !== undefined && !listsChange(homeChanges, need);
}
