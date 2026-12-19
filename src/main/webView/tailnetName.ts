import { lookup, lookupService } from "node:dns/promises";

/** The longest a found name is used before the next ask looks it up again. */
const NAME_LIFE_MS = 10 * 60_000;

type Lookups = {
  /** The whole name the computer's own resolver gives an address. */
  nameOf: (ip: string, port: number) => Promise<string>;
  /** Every address a name resolves to here. */
  addressesOf: (name: string) => Promise<readonly string[]>;
  now: () => number;
};

const systemLookups: Lookups = {
  // `lookupService` asks the system's resolver, where MagicDNS answers; `reverse` asks the name servers alone, which on macOS do not know it.
  nameOf: async (ip, port) => (await lookupService(ip, port)).hostname,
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

  /** The address under its name, as numbers when that name leads elsewhere, or null when the resolver had no name to give. */
  private async ask(address: string): Promise<string | null> {
    const tailnet = /^(100\.\d+\.\d+\.\d+):(\d+)$/.exec(address);
    if (!tailnet?.[1]) return address;
    const [, ip, port] = tailnet;
    const label = (await this.lookups.nameOf(ip, Number(port))).split(".")[0]?.toLowerCase() ?? "";
    // Asked for an address it has no name for, the resolver answers the number itself.
    if (!/^[a-z0-9-]*[a-z][a-z0-9-]*$/.test(label)) return null;
    return (await this.lookups.addressesOf(label)).includes(ip) ? `${label}:${port}` : address;
  }
}
