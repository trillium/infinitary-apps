import { lookup, Resolver } from "node:dns/promises";

/** The longest a found name is used before the next ask looks it up again. */
const NAME_LIFE_MS = 10 * 60_000;

type Lookups = {
  /** The whole name MagicDNS gives an address. */
  nameOf: (ip: string) => Promise<string>;
  /** Every address a name resolves to here. */
  addressesOf: (name: string) => Promise<readonly string[]>;
  now: () => number;
};

const systemLookups: Lookups = {
  // MagicDNS is asked at the one address every tailnet gives it. On macOS the name servers a resolver starts with do not know tailnet names, and inside Electron `lookupService` finds none either, after 35 seconds, though it does in Node.
  nameOf: async (ip) => {
    const magicDns = new Resolver({ timeout: 2_000, tries: 2 });
    magicDns.setServers(["100.100.100.100"]);
    return (await magicDns.reverse(ip))[0] ?? "";
  },
  addressesOf: async (name) => (await lookup(name, { all: true })).map((one) => one.address),
  now: Date.now,
};

/**
 * Names a tailnet address by the short name MagicDNS gives this computer, as
 * a person types it (docs/web-view.md, "The log page"). A browser keeps a
 * link per origin, so the address it is handed has to be the one typed later.
 * The answer is synchronous: an address whose name is not found yet, or whose
 * name does not lead back to it, stays as numbers. The web view's switch looks
 * the name up as it starts to listen, before anyone can ask for it.
 */
export class TailnetName {
  private known: { address: string; named: string; until: number } | null = null;
  private asking: Promise<void> | null = null;

  constructor(private readonly lookups: Lookups = systemLookups) {}

  named(address: string): string {
    const current = this.known?.address === address ? this.known : null;
    if (!current || current.until <= this.lookups.now()) void this.find(address);
    return current?.named ?? address;
  }

  /** Looks the name up now; `named` answers it once this resolves. A lookup with no answer leaves the last name standing, and the next ask looks again. */
  find(address: string): Promise<void> {
    this.asking ??= this.ask(address)
      .catch(() => null)
      .then((named) => {
        if (named !== null)
          this.known = { address, named, until: this.lookups.now() + NAME_LIFE_MS };
        this.asking = null;
      });
    return this.asking;
  }

  /** The address under its name, as numbers when that name leads elsewhere, or null when MagicDNS had no name to give. */
  private async ask(address: string): Promise<string | null> {
    const tailnet = /^(100\.\d+\.\d+\.\d+):(\d+)$/.exec(address);
    if (!tailnet?.[1]) return address;
    const [, ip, port] = tailnet;
    const label = (await this.lookups.nameOf(ip)).split(".")[0]?.toLowerCase() ?? "";
    // A browser reads a host of digits alone as a numbered address.
    if (!/^[a-z0-9-]*[a-z][a-z0-9-]*$/.test(label)) return null;
    return (await this.lookups.addressesOf(label)).includes(ip) ? `${label}:${port}` : address;
  }
}
