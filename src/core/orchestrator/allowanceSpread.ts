import { createHash } from "node:crypto";

/**
 * Every watch refused for a spent allowance is told the same reset time, so
 * all of them would read on the first tick after it and spend hundreds of
 * calls at once. Each instead waits its own share of this span past the reset.
 */
export const ALLOWANCE_SPREAD_MS = 5 * 60_000;

/** When the watch named by `key` reads again, given the host's reset time. The same watch always gets the same share. */
export function afterAllowanceReset(resetAt: number, key: string): number {
  const share = createHash("sha256").update(key).digest().readUInt32BE(0) / 2 ** 32;
  return resetAt + Math.floor(share * ALLOWANCE_SPREAD_MS);
}
