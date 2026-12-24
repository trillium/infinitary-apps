import { createHash } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * What the app spends of GitHub's hourly allowance (`docs/forge.md`,
 * "Counting GitHub calls"). Every program signed in as the same person shares
 * one allowance and GitHub names no caller, so the app tallies its own calls
 * by the part that made them and writes them beside GitHub's own used count;
 * the difference is what other programs spent, or what the app spent before
 * the count began. `GET /rate_limit` is not read:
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
  since: number;
  writtenAt?: number;
  unwritten: boolean;
  callers: Map<string, Row>;
};

type Row = { calls: number; unchanged: number; refused: number };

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
  const count = (input: RequestInfo | URL, init: RequestInit | undefined, response: Response) => {
    const used = Number(response.headers.get("x-ratelimit-used") ?? Number.NaN);
    const reset = Number(response.headers.get("x-ratelimit-reset") ?? Number.NaN);
    if (!Number.isFinite(used) || !Number.isFinite(reset)) return;
    const url = new URL(input instanceof Request ? input.url : String(input));
    const resource = response.headers.get("x-ratelimit-resource") ?? "core";
    // Each account signed in to one host has its own allowance, so a signed call is tallied apart by a short piece of its sign-in's digest.
    const authorization = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    ).get("authorization");
    const account = authorization
      ? ` ${createHash("sha256").update(authorization).digest("base64url").slice(0, 6)}`
      : "";
    const key = `${url.host} ${resource}${account}`;
    let tally = tallies.get(key);
    // A slow answer from the last window: its used count and its "spent" are not this one's.
    if (tally && reset < tally.reset) return;
    if (!tally || reset > tally.reset) {
      if (tally?.unwritten) write(line(key, tally));
      tally = {
        reset,
        used: 0,
        limit: "",
        spent: false,
        since: now(),
        unwritten: false,
        callers: new Map(),
      };
      tallies.set(key, tally);
    }
    // Answers arrive out of order, and the used count only rises within a window.
    tally.used = Math.max(tally.used, used);
    tally.limit = response.headers.get("x-ratelimit-limit") ?? tally.limit;
    const name = caller.getStore() ?? "other";
    const row = tally.callers.get(name) ?? { calls: 0, unchanged: 0, refused: 0 };
    const spent = response.headers.get("x-ratelimit-remaining") === "0";
    // The call that takes the last of the allowance answers 200 with none remaining; only
    // the ones refused after it leave GitHub's used count where it was.
    if (response.status === 304) row.unchanged += 1;
    else if (spent && (response.status === 403 || response.status === 429)) row.refused += 1;
    else row.calls += 1;
    tally.callers.set(name, row);
    tally.unwritten = true;
    const newlySpent = !tally.spent && spent;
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
      count(input, init, response);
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
  const total = (field: keyof Row) => rows.reduce((sum, [, row]) => sum + row[field], 0);
  const each = rows
    .map(([name, row]) => {
      const apart = [
        // i18n-exempt: a line of the GitHub calls log, never shown to a person
        ...(row.unchanged ? [`+${row.unchanged} unchanged`] : []),
        // i18n-exempt: a line of the GitHub calls log, never shown to a person
        ...(row.refused ? [`+${row.refused} refused`] : []),
      ];
      return apart.length ? `${name} ${row.calls} (${apart.join(", ")})` : `${name} ${row.calls}`;
    })
    .join(", ");
  const iso = (ms: number) => new Date(ms).toISOString();
  // i18n-exempt: a line of the GitHub calls log, never shown to a person
  return `${key}: used ${tally.used} of ${tally.limit}, resets ${iso(tally.reset * 1000)}; this app since ${iso(tally.since)}: ${total("calls")} counted, ${total("unchanged")} unchanged and ${total("refused")} refused: ${each}`;
}

/** `base`, counting under `name` the calls no caller has named. */
export function fetchCountedAs(name: string, base: typeof fetch): typeof fetch {
  const named = (input: RequestInfo | URL, init?: RequestInit) =>
    caller.getStore() ? base(input, init) : callingGitHub(name, () => base(input, init));
  return named as typeof fetch;
}
