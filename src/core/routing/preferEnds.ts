import type { AccountSelector } from "./accountRouter";

/**
 * Clears the Prefer for crew work whose end has passed (docs/use-when.md): it
 * unpins the account, then forgets the end. An end is forgotten only once the
 * pin is known gone, so an account whose computer has not reported yet is tried
 * again next tick, and one computer failing never holds back the others' keys.
 */
export async function endPreferences(options: {
  ends: Record<string, number>;
  now: number;
  stateOf: (key: string) => ReturnType<AccountSelector["preferEndState"]>;
  unpin: (key: string, providerId: string) => Promise<unknown>;
  forget: (key: string) => void;
}): Promise<void> {
  for (const [key, end] of Object.entries(options.ends)) {
    if (options.now < end) continue;
    try {
      const at = options.stateOf(key);
      if (at.state === "ended") await options.unpin(key, at.providerId);
      if (at.state === "ended" || at.state === "unpinned") options.forget(key);
    } catch {
      // That computer is out of reach: its end stays and the next tick tries again.
    }
  }
}

/** Registers the clock tick that ends each Prefer for crew work whose end has passed. */
export function registerPreferEnds(options: {
  ticker: {
    register(name: string, period: number, run: () => Promise<void>): void;
    now(): number;
  };
  period: number;
  ends: () => Record<string, number>;
  /** The account's computer (null for this Mac) and its id there, from the key the ends are kept by. */
  split: (key: string) => { deviceId: string | null; accountId: string };
  selectors: { at(deviceId: string | null): Pick<AccountSelector, "preferEndState"> };
  unpin: (deviceId: string | null, providerId: string) => Promise<unknown>;
  forget: (key: string) => void;
}): void {
  options.ticker.register("prefer-ends", options.period, () =>
    endPreferences({
      ends: options.ends(),
      now: options.ticker.now(),
      stateOf: (key) => {
        const { deviceId, accountId } = options.split(key);
        return options.selectors.at(deviceId).preferEndState(accountId);
      },
      unpin: (key, providerId) => options.unpin(options.split(key).deviceId, providerId),
      forget: options.forget,
    }),
  );
}
