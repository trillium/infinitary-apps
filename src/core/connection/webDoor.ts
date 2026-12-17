import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { BlockList, isIP } from "node:net";
import { type NetworkInterfaceInfo, networkInterfaces } from "node:os";

/**
 * Who may reach a page this computer serves over HTTP, shared by the web view
 * (docs/web-view.md) and the card pages (docs/card-pages.md): a peer on
 * loopback or the tailnet, a Host a person could have typed, and a request
 * that no other site's page sent.
 */

/**
 * The addresses Tailscale gives a device: its shared IPv4 range and its own
 * IPv6 prefix. The home and office ranges, link-local and every public
 * address are outside it.
 */
const TAILNET = new BlockList();
TAILNET.addSubnet("100.64.0.0", 10, "ipv4");
TAILNET.addSubnet("fd7a:115c:a1e0::", 48, "ipv6");

const LOOPBACK = new BlockList();
LOOPBACK.addSubnet("127.0.0.0", 8, "ipv4");
LOOPBACK.addAddress("::1", "ipv6");

const unmapped = (address: string): string =>
  address.toLowerCase().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");

/**
 * Every Tailscale address this Mac's interfaces carry, IPv4 first: the ones
 * a name on the tailnet resolves to, so a page opened by its short name finds
 * a listener whichever family the browser tries.
 */
export function tailnetInterfaceAddresses(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): string[] {
  const found = new Set<string>();
  for (const entry of Object.values(interfaces).flat()) {
    if (entry && !entry.internal && onTailnet(entry.address))
      found.add(entry.address.toLowerCase());
  }
  return [...found].sort((a, b) => Number(isIP(a) === 6) - Number(isIP(b) === 6));
}

/**
 * Whether an address is one Tailscale gives a device. The only address
 * besides loopback these pages listen on or answer a peer from.
 */
export function onTailnet(address: string): boolean {
  const plain = unmapped(address);
  const family = isIP(plain);
  return family !== 0 && TAILNET.check(plain, family === 4 ? "ipv4" : "ipv6");
}

/** Whether a peer's address is this Mac's loopback. */
export function peerIsLoopback(address: string | undefined): boolean {
  const plain = unmapped(address ?? "");
  const family = isIP(plain);
  return family !== 0 && LOOPBACK.check(plain, family === 4 ? "ipv4" : "ipv6");
}

/** Whether a peer's address is loopback or on the tailnet: the only peers answered. */
export function peerIsOurs(address: string | undefined): boolean {
  if (!address) return false;
  return peerIsLoopback(address) || onTailnet(address);
}

/**
 * Whether a `Host` header names a place a person could have typed for this
 * Mac: an address, `localhost`, a one-label name on the private network, or a
 * `.ts.net` name. Any other name is a page trying to reach this port through
 * a name of its own (DNS rebinding).
 */
export function hostIsOurs(header: string | undefined): boolean {
  if (!header) return false;
  let host: string;
  try {
    host = new URL(`http://${header}`).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (isIP(host) !== 0) return true;
  if (host === "localhost") return true;
  if (!host.includes(".")) return true;
  return host.endsWith(".ts.net");
}

/** Whether the request came from the served page itself, or from no page at all. */
export function originIsOurs(request: Pick<IncomingMessage, "headers">): boolean {
  const origin = request.headers.origin;
  return origin === undefined || origin === `http://${request.headers.host}`;
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Whether a presented token is the expected one, in time that does not depend on how much of it matched. */
export function tokenMatches(presented: string, expected: string): boolean {
  return timingSafeEqual(digest(presented), digest(expected));
}

/** How a URL names one listening address and port: an IPv6 address goes in brackets. */
export function hostAndPort(address: string, port: number): string {
  return isIP(address) === 6 ? `[${address}]:${port}` : `${address}:${port}`;
}
