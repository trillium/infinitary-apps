import { type ComputerNames, isSafeCardHref, NO_COMPUTERS } from "@shared/linkify";

/**
 * Allowlist for renderer-initiated shell.openExternal (card links, auth).
 * Broader than the window-open github host list: any https, plus http
 * loopback, and http to the person's own computers by their short names
 * when the caller read them (`computers`). javascript:, file:, and other
 * schemes stay closed.
 */
export function isAllowedOpenExternalUrl(
  value: string,
  computers: ComputerNames = NO_COMPUTERS,
): boolean {
  return isSafeCardHref(value, computers);
}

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
  const names = await computers().catch(() => NO_COMPUTERS);
  return isAllowedOpenExternalUrl(value, names);
}
