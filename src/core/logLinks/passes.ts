import { createHash, randomBytes } from "node:crypto";
import {
  LOG_PAGE_PATH,
  LOG_PASS_LIFE_MS,
  LOG_PASS_PARAM,
  type LogPassAnswer,
} from "@shared/logLinks";
import type { LogLinkStore } from "./store";

/** Whose browser a pass is for: `id` is absent for a browser that is no paired device, whose link replaces none. */
export type LogDevice = { id?: string; name: string };

export type LogPass = {
  /** The whole address that device's browser opens, the pass in its fragment. */
  address: string;
  /**
   * Whether a browser swapped the pass within `ms`. One not swapped by then
   * ends, so a late page can never open beside another way already offered.
   */
  taken(ms: number): Promise<boolean>;
  end(): void;
};

type Waiting = { device: LogDevice; until: number; swapped: boolean; took?: () => void };

/**
 * One-time passes to the log page (docs/web-view.md, "The log page"): how a
 * device's browser gets its link when the captain's words or press ask for
 * it, with no key in an address, a card or an answer. A pass works once, for
 * `LOG_PASS_LIFE_MS`, and lives only in this run's memory, by its digest. The
 * link is made when the page swaps the pass, so a pass no browser opened
 * leaves no link.
 */
export class LogPasses {
  private readonly waiting = new Map<string, Waiting>();

  constructor(
    private readonly options: {
      links: Pick<LogLinkStore, "make">;
      /** Where the web view serves the page now, or null while it is off. */
      page: () => string | null;
      now?: () => number;
      /** Waits; a test plays the clock. */
      wait?: (ms: number, then: () => void) => void;
    },
  ) {}

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  /** A pass for one device's browser, or null while the web view is off and no page can open. */
  make(device: LogDevice): LogPass | null {
    const page = this.options.page();
    if (page === null) return null;
    const now = this.now();
    for (const [digest, one] of this.waiting) if (one.until <= now) this.waiting.delete(digest);
    const pass = randomBytes(24).toString("base64url");
    const digest = digestOf(pass);
    const held: Waiting = { device, until: now + LOG_PASS_LIFE_MS, swapped: false };
    this.waiting.set(digest, held);
    return {
      address: `http://${page}${LOG_PAGE_PATH}#${LOG_PASS_PARAM}=${pass}`,
      taken: (ms) =>
        new Promise((resolve) => {
          if (held.swapped) return resolve(true);
          held.took = () => resolve(true);
          (this.options.wait ?? ((after, then) => setTimeout(then, after).unref?.()))(ms, () => {
            this.waiting.delete(digest);
            resolve(held.swapped);
          });
        }),
      end: () => void this.waiting.delete(digest),
    };
  }

  /** Swaps a presented pass for its device's own link; null for any other, with nothing made. */
  swap(presented: string): LogPassAnswer | null {
    const digest = digestOf(presented);
    const held = this.waiting.get(digest);
    if (!held || held.until <= this.now()) return null;
    const { key } = this.options.links.make(held.device.name, held.device.id);
    this.waiting.delete(digest);
    held.swapped = true;
    held.took?.();
    return { key };
  }
}

function digestOf(pass: string): string {
  return createHash("sha256").update(pass).digest("hex");
}
