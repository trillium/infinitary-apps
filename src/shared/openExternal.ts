import { isSafeCardHref } from "./linkify";
import { isLogPassAddress } from "./logLinks";

/**
 * Allowlist for renderer-initiated shell.openExternal (card links, auth).
 * Broader than the window-open github host list: any https, plus http
 * loopback, plus the log page's own address with a one-time pass on the
 * tailnet. javascript:, file:, and other schemes stay closed. The desktop's
 * core and a web view's page ask the same question of an address.
 */
export function isAllowedOpenExternalUrl(value: string): boolean {
  return isSafeCardHref(value) || isLogPassAddress(value);
}
