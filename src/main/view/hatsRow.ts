import { contractChange, listsChange } from "@core/connection/contractChanges";

/** The Cursorless hats row a window reads and saves (`hats-settings.md`). */
const HATS_SETTINGS = contractChange("hats-settings");

/** The requests of the Cursorless hats row. */
const HATS_CHANNELS: ReadonlySet<string> = new Set([
  "inf:settings:hats:get",
  "inf:settings:hats:set",
]);

/** Whether a request reads or saves the hats row of a home without the change, which keeps no such row. */
export function hatsRowMissing(channel: string, homeChanges: readonly string[] | null): boolean {
  return HATS_CHANNELS.has(channel) && !listsChange(homeChanges, HATS_SETTINGS);
}
