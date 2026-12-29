import { isPhoneSystem } from "./deviceNames";

/**
 * What counts as an address in a card's words, and which addresses a card
 * may open. A plain-text body and a thread message on the computer are split here
 * (`splitCardBodyUrls`); the card frame's
 * bridge links the addresses an HTML body writes as words
 * (src/shared/plugins/frameLinkScript.ts), and the phone links a reply's
 * (PhoneLinkedWords.swift in the phone's kit). Only the data below is spliced
 * into the bridge's text and generated into the phone's contract; each keeps
<<<<<<< ours
 * its own twins of the trimming, finding and opener logic (the bridge's
 * `addressIn`, `unmatched`, `opens` and `addressesFound`; the phone's
 * `PhoneLinkedWords`), which a change to `trimTrailingUrlPunctuation`,
 * `addressesIn`, `isSafeCardHref` or these caps must mirror. The phone's kit
 * tests read this file's own split of the same replies.
 *
 * A computer's short name and port written as words, such as `macbook:8300`,
 * is an address too, but only for a name of the person's own computers
 * (`computerLinkNames`), which the window reads from the device list and
 * hands the split, the bridge and the opener; plain http opens only to those
 * names besides this computer. The phone reads no device list, so its words
 * link none (docs/card-authoring.md, "Style").
||||||| base
 * its own twins of the trimming and opener logic (the bridge's `addressIn`,
 * `unmatched` and `opens`; the phone's `PhoneLinkedWords`), which a change to
 * `trimTrailingUrlPunctuation`, `isSafeCardHref` or these caps must mirror. The phone's
 * kit tests read this file's own split of the same replies.
=======
 * its own twins of the trimming and opener logic (the bridge's `addressIn`,
 * `unmatched`, `opens`, `listed` and `writtenOut`; the phone's `PhoneLinkedWords`),
 * which a change to `trimTrailingUrlPunctuation`, `isSafeCardHref`,
 * `listsPrivateSite`, `isWrittenOutHost` or these caps must mirror. The phone's
 * kit tests read this file's own split of the same replies, and
 * src/core/openExternal.privateSites.test.ts holds every copy to one rule.
 *
 * The captain's Private sites list (docs/task-browser.md, "Private sites") is
 * an argument here, never read: each reader passes the list it heard from the
 * home, and a reader that has none passes nothing, which opens plain http only
 * to this device's own loopback names.
>>>>>>> theirs
 */

/**
 * The longest address a card frame's `link` message can carry
 * (`frameMessageSchema`). A card body links an address only within this:
 * a longer one stays words, because the window drops the message before it
 * can open the address or show the refusal notice.
 */
export const FRAME_LINK_HREF_MAX = 2_048;

/**
 * The longest address `inf:app:open-external` accepts. A thread links an
 * address only within this, so a press never meets a request the channel rejects.
 */
export const OPEN_EXTERNAL_HREF_MAX = 4_096;

/**
 * A card's words: text, or an address the safe opener takes. `href` is the
 * address it opens when the words are not it: a computer's short name and
 * port, written with no scheme.
 */
export type CardBodyPart =
  | { type: "text"; value: string }
  | { type: "url"; value: string; href?: string };

/** The lowercase short names of the person's own computers that card words may link (`computerLinkNames`). */
export type ComputerNames = ReadonlySet<string>;
export const NO_COMPUTERS: ComputerNames = new Set();

/**
 * An address in words, as a case-blind pattern: scheme-anchored, so javascript:, file: and friends never match.
 * It ends at the CJK symbols and punctuation block and at full-width punctuation (not full-width letters or
 * digits), which Chinese and Japanese words write right after an address with no space between.
 */
export const URL_IN_TEXT =
  "https?:\\/\\/[^\\s<>\"'`\\u3000-\\u303f\\uff01-\\uff0f\\uff1a-\\uff20\\uff3b-\\uff40\\uff5b-\\uff65]+";
const URL_RE = new RegExp(URL_IN_TEXT, "gi");

/**
 * A computer's short name and port written as words, such as `macbook:8300`
 * or `studio:3000/status?tab=runs`, as a case-blind pattern: one DNS label,
 * a colon, a port that no letter, digit, hyphen or underscore continues,
 * then an optional path, query or fragment ending where `URL_IN_TEXT` ends.
 * It finds candidates only: the name must be one of the person's computers,
 * and the character before it none of `COMPUTER_NAME_JOINED_AFTER`.
 */
export const COMPUTER_ADDRESS_IN_TEXT =
  "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?:[0-9]{1,5}(?![0-9a-z_-])(?:[/?#][^\\s<>\"'`\\u3000-\\u303f\\uff01-\\uff0f\\uff1a-\\uff20\\uff3b-\\uff40\\uff5b-\\uff65]*)?";
const COMPUTER_ADDRESS_RE = new RegExp(COMPUTER_ADDRESS_IN_TEXT, "gi");
/**
 * A character that makes the name part of something longer: a word, a
 * dotted host (`a.macbook:80`), an address's path (`https://x.dev/macbook:80`),
 * a user (`sam@macbook:22`) or another port.
 */
export const COMPUTER_NAME_JOINED_AFTER =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-.:/@%";
/** One DNS label: the shape of a name a private network's resolver, such as Tailscale's, answers for. */
const COMPUTER_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Punctuation that ends a sentence around an address rather than the address itself. */
export const URL_TRAILING_PUNCTUATION = ".,;:!?'";
/** Each closing bracket an address keeps only when the address opened it: "(see https://x.dev/a)". */
export const URL_CLOSERS: Readonly<Record<string, string>> = { ")": "(", "]": "[", "}": "{" };
/**
 * The hosts plain http may always reach from a card: this computer, and genuine `.localhost` names under
 * `LOCALHOST_SUFFIX`. Any other plain http host opens only when the captain's Private sites list covers it.
 */
export const LOOPBACK_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "::1", "[::1]"];
export const LOCALHOST_SUFFIX = ".localhost";

function unmatchedCloser(value: string, open: string, close: string): boolean {
  let depth = 0;
  for (const char of value) {
    if (char === open) depth += 1;
    else if (char === close) depth -= 1;
  }
  return depth < 0;
}

export function trimTrailingUrlPunctuation(raw: string): { url: string; trailing: string } {
  let url = raw;
  let trailing = "";
  while (url.length > 0) {
    const last = url[url.length - 1];
    if (!last) break;
    const opener = URL_CLOSERS[last];
    const strip =
      URL_TRAILING_PUNCTUATION.includes(last) ||
      (opener !== undefined && unmatchedCloser(url, opener, last));
    if (!strip) break;
    url = url.slice(0, -1);
    trailing = last + trailing;
  }
  return { url, trailing };
}

/**
 * Whether a private sites entry covers a host: the host is the entry's name, or a
 * name under an entry that is a suffix (`.corp.example`). Case and a trailing dot
 * on the host do not count. Task browsers read the same answer.
 */
export function listsPrivateSite(sites: readonly string[], hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host.length === 0) return false;
  return sites.some((site) => (site.startsWith(".") ? host.endsWith(site) : host === site));
}

/**
 * Whether a host is a written-out address rather than a name: an IPv6 address,
 * or a host whose last part is a number (decimal, or `0x` hex), which a web
 * address reads as an IPv4 address. A card never opens one over plain http by
 * the list, as a task browser never reaches one by it, even if an entry looked
 * like one.
 */
export function isWrittenOutHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host.includes(":") || host.startsWith("[")) return true;
  const last = host.slice(host.lastIndexOf(".") + 1);
  return /^[0-9]+$/.test(last) || /^0x[0-9a-f]*$/.test(last);
}

/**
 * Card-link allowlist shared by the markdown renderer and main's
<<<<<<< ours
 * open-external gate: any https, plus http loopback, genuine
 * dot-delimited `.localhost` subdomains and the person's own computers by
 * their short names (`computers`). javascript:, file:, and other schemes
 * stay closed.
||||||| base
 * open-external gate: any https, plus http loopback and genuine
 * dot-delimited `.localhost` subdomains. javascript:, file:, and other
 * schemes stay closed.
=======
 * open-external gate: any https, plus http to loopback, to genuine
 * dot-delimited `.localhost` subdomains, and to a name the captain's
 * Private sites list covers, never to a written-out address that way.
 * javascript:, file:, and other schemes stay closed.
>>>>>>> theirs
 */
<<<<<<< ours
export function isSafeCardHref(value: string, computers: ComputerNames = NO_COMPUTERS): boolean {
||||||| base
export function isSafeCardHref(value: string): boolean {
=======
export function isSafeCardHref(value: string, privateSites: readonly string[] = []): boolean {
>>>>>>> theirs
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return true;
    if (url.protocol === "http:") {
      const host = url.hostname.toLowerCase();
<<<<<<< ours
      return (
        LOOPBACK_HOSTS.includes(host) || host.endsWith(LOCALHOST_SUFFIX) || computers.has(host)
      );
||||||| base
      return LOOPBACK_HOSTS.includes(host) || host.endsWith(LOCALHOST_SUFFIX);
=======
      if (LOOPBACK_HOSTS.includes(host) || host.endsWith(LOCALHOST_SUFFIX)) return true;
      return !isWrittenOutHost(host) && listsPrivateSite(privateSites, host);
>>>>>>> theirs
    }
    return false;
  } catch {
    return false;
  }
}

/** What a computer's short name and port written as words opens: plain http, as a private network serves it. */
export function computerAddressHref(words: string): string {
  return `http://${words}`;
}

/** A device as the list shows it, for the names it answers to (`DeviceView`, src/shared/devices.ts). */
export type ComputerNameSource = {
  name: string;
  ownName?: string | undefined;
  remoteLogin?: string | undefined;
  system?: string | undefined;
};

/**
 * The short names of the person's own computers that card words may link:
 * every computer on the device list by the name it shows, its own name and
 * the host of the address it was added at, and this computer by its own name
 * and the one chosen for it, each kept only when it is one DNS label, such
 * as `macbook` or `studio`, and not digits alone. A phone runs no server, so
 * its names never link. A dotted address (`sam@mini.local`) names no short
 * name, and a display name with spaces never resolves.
 */
export function computerLinkNames(
  devices: readonly ComputerNameSource[],
  own?: { name: string; chosen?: string | undefined },
): ComputerNames {
  const names = new Set<string>();
  const keep = (word: string | undefined) => {
    const name = word?.trim().toLowerCase();
    if (!name || !COMPUTER_NAME.test(name) || /^[0-9]+$/.test(name)) return;
    if (LOOPBACK_HOSTS.includes(name)) return;
    names.add(name);
  };
  for (const device of devices) {
    if (isPhoneSystem(device.system)) continue;
    keep(device.name);
    keep(device.ownName);
    keep(addressHost(device.remoteLogin));
  }
  keep(own?.name);
  keep(own?.chosen);
  return names;
}

/** The host of an address a computer was added at: `sam@studio`, `ssh://sam@studio:2222` and `studio` all give `studio`. */
function addressHost(address: string | undefined): string | undefined {
  if (!address) return undefined;
  const rest = address.replace(/^ssh:\/\//i, "");
  const host = rest.slice(rest.lastIndexOf("@") + 1);
  return host.split(":")[0];
}

type FoundAddress = { start: number; words: string; href: string };

/**
 * Every address card words write that the safe opener takes, in order and
 * apart: each scheme-anchored one, then each computer's short name and port
 * that no scheme-anchored match covers.
 */
function addressesIn(text: string, computers: ComputerNames): FoundAddress[] {
  const found: FoundAddress[] = [];
  const covered: [number, number][] = [];
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    covered.push([start, start + match[0].length]);
    const { url } = trimTrailingUrlPunctuation(match[0]);
    if (url && isSafeCardHref(url, computers)) found.push({ start, words: url, href: url });
  }
  if (computers.size > 0) {
    for (const match of text.matchAll(COMPUTER_ADDRESS_RE)) {
      const start = match.index ?? 0;
      const before = start > 0 ? text.charAt(start - 1) : "";
      if (before && COMPUTER_NAME_JOINED_AFTER.includes(before)) continue;
      if (covered.some(([from, to]) => start < to && start + match[0].length > from)) continue;
      const { url: words } = trimTrailingUrlPunctuation(match[0]);
      const href = computerAddressHref(words);
      const name = words.slice(0, words.indexOf(":")).toLowerCase();
      if (computers.has(name) && isSafeCardHref(href, computers))
        found.push({ start, words, href });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/**
 * A card's words split at the addresses they write: only an address the safe
 * opener takes, and that the path can carry, is a part of its own, so a link
<<<<<<< ours
 * never stands where a press would open nothing. `max` is the path's cap on
 * the address a press opens: a thread uses `OPEN_EXTERNAL_HREF_MAX`, a card
 * body `FRAME_LINK_HREF_MAX`. A computer's short name and port is one only
 * for a name in `computers`. The phone's kit tests replay the thread split,
 * with no computers.
||||||| base
 * never stands where a press would open nothing. `max` is the path's cap:
 * a thread uses `OPEN_EXTERNAL_HREF_MAX`, a card body `FRAME_LINK_HREF_MAX`.
 * The phone's kit tests replay the thread split.
=======
 * never stands where a press would open nothing. `max` is the path's cap:
 * a thread uses `OPEN_EXTERNAL_HREF_MAX`, a card body `FRAME_LINK_HREF_MAX`.
 * `privateSites` is the list the reader heard from the home.
 * The phone's kit tests replay the thread split.
>>>>>>> theirs
 */
export function splitCardBodyUrls(
  body: string,
  max = OPEN_EXTERNAL_HREF_MAX,
<<<<<<< ours
  computers: ComputerNames = NO_COMPUTERS,
||||||| base
export function splitCardBodyUrls(body: string, max = OPEN_EXTERNAL_HREF_MAX): CardBodyPart[] {
=======
  privateSites: readonly string[] = [],
>>>>>>> theirs
): CardBodyPart[] {
  const parts: CardBodyPart[] = [];
  let cursor = 0;
<<<<<<< ours
  for (const { start, words, href } of addressesIn(body, computers)) {
    if (href.length > max) continue;
||||||| base
  for (const match of body.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const { url } = trimTrailingUrlPunctuation(match[0]);
    if (!url || url.length > max || !isSafeCardHref(url)) continue;
=======
  for (const match of body.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const { url } = trimTrailingUrlPunctuation(match[0]);
    if (!url || url.length > max || !isSafeCardHref(url, privateSites)) continue;
>>>>>>> theirs
    if (start > cursor) {
      parts.push({ type: "text", value: body.slice(cursor, start) });
    }
    parts.push(
      href === words ? { type: "url", value: words } : { type: "url", value: words, href },
    );
    cursor = start + words.length;
  }
  if (cursor < body.length) {
    parts.push({ type: "text", value: body.slice(cursor) });
  }
  return parts;
}
