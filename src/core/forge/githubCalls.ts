import { AsyncLocalStorage } from "node:async_hooks";

/**
 * What the app spends of GitHub's hourly allowance (`docs/forge.md`,
 * "Counting GitHub calls"). Every program signed in as the same person shares
 * one allowance and GitHub names no caller, so the app tallies its own calls
 * by the part that made them and writes them beside GitHub's own used count;
 * the difference is what other programs spent. `GET /rate_limit` is not read:
 * it reports a different counter from the one GitHub enforces.
 */

/** The shortest time between two lines about one allowance, but for the line that says it is spent. */
export const GITHUB_CALLS_LINE_MS = 5 * 60_000;

const caller = new AsyncLocalStorage<string>();

/** Runs `work`, counting the GitHub calls inside it under `name`; the innermost name wins. */
export function callingGitHub<T>(name: string, work: () => T): T {
  return caller.run(name, work);
}

type Tally = {
  reset: number;
  used: number;
  limit: string;
  spent: boolean;
  writtenAt?: number;
  unwritten: boolean;
  callers: Map<string, { calls: number; unchanged: number }>;
};

/**
 * `base`, tallying every answer that carries GitHub's used count; any other
 * (a signed download, a sign-in page) is not a metered call. It sits under
 * the conditional reads, so it sees a 304 as GitHub sent it: unchanged, and
 * free.
 */
export function countedGitHubCalls(
  base: typeof fetch,
  write: (line: string) => void,
  now: () => number = Date.now,
): typeof fetch {
  // Each API address and resource (core, search, graphql) has its own allowance.
  const tallies = new Map<string, Tally>();
  const count = (input: RequestInfo | URL, response: Response) => {
    const used = Number(response.headers.get("x-ratelimit-used") ?? Number.NaN);
    const reset = Number(response.headers.get("x-ratelimit-reset") ?? Number.NaN);
    if (!Number.isFinite(used) || !Number.isFinite(reset)) return;
    const url = new URL(input instanceof Request ? input.url : String(input));
    const resource = response.headers.get("x-ratelimit-resource") ?? "core";
    const key = `${url.host} ${resource}`;
    let tally = tallies.get(key);
    // A later reset opens a new window; an earlier one is a slow answer from the last.
    if (!tally || reset > tally.reset) {
      if (tally?.unwritten) write(line(key, tally));
      tally = { reset, used: 0, limit: "", spent: false, unwritten: false, callers: new Map() };
      tallies.set(key, tally);
    }
    // Answers arrive out of order, and the used count only rises within a window.
    if (reset === tally.reset) tally.used = Math.max(tally.used, used);
    tally.limit = response.headers.get("x-ratelimit-limit") ?? tally.limit;
    const name = caller.getStore() ?? "other";
    const row = tally.callers.get(name) ?? { calls: 0, unchanged: 0 };
    if (response.status === 304) row.unchanged += 1;
    else row.calls += 1;
    tally.callers.set(name, row);
    tally.unwritten = true;
    const newlySpent = !tally.spent && response.headers.get("x-ratelimit-remaining") === "0";
    tally.spent ||= newlySpent;
    const at = now();
    if (!newlySpent && tally.writtenAt !== undefined && at - tally.writtenAt < GITHUB_CALLS_LINE_MS)
      return;
    write(line(key, tally));
    tally.writtenAt = at;
    tally.unwritten = false;
  };
  const counted = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const response = await base(input, init);
    try {
      count(input, response);
    } catch (error) {
      // A full disk must not turn an answered request, a merge among them, into a failed one.
      console.warn("[forge] could not count a GitHub call:", error);
    }
    return response;
  };
  return counted as typeof fetch;
}

/** One window's tally so far, the caller that spent most first. */
function line(key: string, tally: Tally): string {
  const rows = [...tally.callers].sort(([, a], [, b]) => b.calls - a.calls);
  const total = (field: "calls" | "unchanged") =>
    rows.reduce((sum, [, row]) => sum + row[field], 0);
  const each = rows
    .map(([name, row]) =>
      row.unchanged ? `${name} ${row.calls} (+${row.unchanged} unchanged)` : `${name} ${row.calls}`,
    )
    .join(", ");
  return `${key}: used ${tally.used} of ${tally.limit}, resets ${new Date(tally.reset * 1000).toISOString()}; this app ${total("calls")} counted and ${total("unchanged")} unchanged: ${each}`;
}

/** `base`, counting under `name` the calls no caller has named. */
export function fetchCountedAs(name: string, base: typeof fetch): typeof fetch {
  const named = (input: RequestInfo | URL, init?: RequestInit) =>
    caller.getStore() ? base(input, init) : callingGitHub(name, () => base(input, init));
  return named as typeof fetch;
}
