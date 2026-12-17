import { CARD_PAGE_KEY_FRAGMENT, CARD_PAGE_PATH } from "./cardPages";
import { isSafeCardHref } from "./linkify";

/**
 * Allowlist for renderer-initiated shell.openExternal (card links, auth).
 * Broader than the window-open github host list: any https, plus http
 * loopback, plus a card page's own address on the tailnet. javascript:,
 * file:, and other schemes stay closed. The desktop's core and a web view's
 * page ask the same question of an address.
 */
export function isAllowedOpenExternalUrl(value: string): boolean {
  return isSafeCardHref(value) || isCardPageAddress(value);
}

/** The path a card page is served at: its id and nothing else. */
const CARD_PAGE_ADDRESS_PATH = new RegExp(`^${CARD_PAGE_PATH}pg-[0-9a-f]{12}$`);
const CARD_PAGE_ADDRESS_HASH = new RegExp(`^#${CARD_PAGE_KEY_FRAGMENT}=[A-Za-z0-9_-]+$`);

/**
 * Whether an address is a card page's (docs/card-pages.md): plain HTTP, which
 * the tailnet encrypts, to a tailnet IP address and no name, so only that
 * exact shape passes. A URL writes an IPv4 host as four numbers however it was
 * typed, and an IPv6 one in brackets, compressed and lower case.
 */
export function isCardPageAddress(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const v4 = /^100\.(\d+)\.\d+\.\d+$/.exec(url.hostname);
  const second = v4 ? Number(v4[1]) : -1;
  return (
    url.protocol === "http:" &&
    !url.username &&
    !url.password &&
    ((second >= 64 && second <= 127) || url.hostname.startsWith("[fd7a:115c:a1e0:")) &&
    CARD_PAGE_ADDRESS_PATH.test(url.pathname) &&
    CARD_PAGE_ADDRESS_HASH.test(url.hash)
  );
}
