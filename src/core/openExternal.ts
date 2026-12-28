import type { OwnComputerNames } from "@shared/devices";
import {
  type ComputerNameSource,
  type ComputerNames,
  computerLinkNames,
  NO_COMPUTERS,
} from "@shared/linkify";
import { isAllowedOpenExternalUrl } from "@shared/openExternal";
import type { Appearance } from "@shared/preferences";

export { isAllowedOpenExternalUrl } from "@shared/openExternal";

/**
 * The window's own open gate (`inf:app:open-external`): the allowlist, with
 * the person's computer names read only for a plain http address it would
 * otherwise refuse, so an https or loopback open asks the device list
 * nothing. A list that cannot be read names no computer.
 */
export async function isAllowedWindowOpenUrl(
  value: string,
  computers: () => Promise<ComputerNames>,
): Promise<boolean> {
  if (isAllowedOpenExternalUrl(value)) return true;
  if (!/^http:/i.test(value)) return false;
  const names = await computers().catch((): ComputerNames => new Set());
  return isAllowedOpenExternalUrl(value, names);
}

/** Where the gate reads the names from: the first mate the window shows. */
export type ComputerNamesRead = {
  look: () => Promise<Pick<Appearance, "computerLinks">>;
  devices: () => Promise<readonly ComputerNameSource[]>;
  own: () => Promise<OwnComputerNames>;
};

/**
 * The names the gate opens plain http to, as the window's card links read
 * them (`computerLinkNames`), and none while the look turns computer links
 * off, so a press the window would not draw as a link opens nothing either.
 */
export async function linkedComputerNames(read: ComputerNamesRead): Promise<ComputerNames> {
  if ((await read.look()).computerLinks === false) return NO_COMPUTERS;
  return computerLinkNames(await read.devices(), await read.own());
}
