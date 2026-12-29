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
<<<<<<< ours
 * The names the gate opens plain http to, as the window's card links read
 * them (`computerLinkNames`), and none while the look turns computer links
 * off, so a press the window would not draw as a link opens nothing either.
||||||| base
 * Allowlist for renderer-initiated shell.openExternal (card links, auth).
 * Broader than the window-open github host list: any https, plus http
 * loopback. javascript:, file:, and other schemes stay closed.
=======
 * Allowlist for the opens no card link asks for (sign-in pages, an
 * integration's pages, the host's own opens): any https, plus http loopback.
 * Broader than the window-open github host list; javascript:, file:, and
 * other schemes stay closed. A card's, thread's or record's link goes through
 * `opensFromCard`, which also takes listed private sites.
>>>>>>> theirs
 */
export async function linkedComputerNames(read: ComputerNamesRead): Promise<ComputerNames> {
  if ((await read.look()).computerLinks === false) return NO_COMPUTERS;
  return computerLinkNames(await read.devices(), await read.own());
}

/**
 * The window's gate on a link a card, a thread or a record asks to open
 * (`inf:app:open-external`): what `isAllowedOpenExternalUrl` takes, and
 * plain http to a name the captain's Private sites list covers, the list
 * read from the home only for such an address (`readSites`, the
 * `inf:browser:private-sites` read, on the home and from a view alike). A
 * list that cannot be read opens nothing more.
 */
export async function opensFromCard(
  value: string,
  readSites: () => Promise<readonly string[]>,
): Promise<boolean> {
  if (isSafeCardHref(value)) return true;
  if (!value.toLowerCase().startsWith("http:")) return false;
  let sites: readonly string[];
  try {
    sites = await readSites();
  } catch {
    return false;
  }
  return isSafeCardHref(value, sites);
}
