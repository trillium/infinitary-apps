import { readFile } from "node:fs/promises";
import type { CutOff } from "@shared/authFailure";
import { readClaudeQuotaSource } from "../quota/claudeQuotaSource";
import type { ProviderOutcome } from "../quota/outcome";
import type { CachedQuota, QuotaView } from "../quota/quotaSource";
import {
  parseSetupToken,
  registerSetupTokenPool,
  SETUP_TOKEN_CACHE_MS,
  setupTokenDigest,
} from "./claudeSetupToken";

/**
 * Several Claude setup tokens, one of which a turn runs on
 * (docs/claude-client.md, "A pool of setup tokens"). Each token is a file the
 * person keeps (`claude setup-token` made it) or a value the app keeps in
 * protected storage, beside the account it belongs to; which one a turn uses is the one with the most allowance left,
 * according to a quota source (`quotaSource.ts`), the snapshot one machine
 * keeps for all. With no source, or a source that is down, the tokens are
 * unmetered and the first readable one in the settings' order is used: a
 * turn is never held for a reading.
 *
 * A token's value is read here and handed to the code that starts a client,
 * and goes nowhere else: not a log, not a setting, not a message. Nothing in
 * this module logs at all.
 */

/**
 * One token of the pool: the account it belongs to, and where its value is
 * kept. A `file` is the person's own token file; with none, the value is in
 * protected storage and `TokenPool.secret` reads it.
 */
export type PoolToken = {
  account: string;
  file?: string;
  /** The protected-storage reference of a kept token: replacing a token under the same account changes it, which a login stamp reads as an edit. */
  ref?: string;
  /** A paused token is never picked, and does not count as another to step to. */
  paused?: boolean;
};

/** How a turn picks: the most allowance left, or the person's own order until a token is nearly spent. */
export type PoolRule = "most-left" | "order";

/** A token left alone while its share left is at or below this, when another has more (percent). */
export const DEFAULT_RESERVE_PERCENT = 10;

export type TokenPool = {
  tokens: readonly PoolToken[];
  /** Where each account's allowance is read from; absent means every token is unmetered. */
  quota?: CachedQuota;
  /** Defaults to `most-left`, the rule a run's settings file always meant. */
  rule?: PoolRule;
  /** With the `order` rule: a token at or below this share left gives way to the next one. */
  reservePercent?: number;
  /** Reads the value of a token that has no file, by its account. */
  secret?: (account: string) => Promise<string | undefined>;
  /** Accounts held until a reset, kept across restarts; absent means holds last for this run only. */
  holds?: HoldKeeper;
};

/** Where holds are kept: read once when the pool is configured, written on each change. */
export type HoldKeeper = {
  read(): Readonly<Record<string, number>>;
  write(holds: Readonly<Record<string, number>>): void;
};

export type PoolPick = {
  account: string;
  token: string;
  /** The reading the pick was made on; absent when no quota source is named. */
  view?: QuotaView;
};

export type ReadPoolOptions = {
  /** Reads one token file's text; a stand-in for tests. */
  readFile?: (path: string) => Promise<string>;
  now?: () => number;
  /** A pool to pick from in place of the configured one; the token folder's own. */
  pool?: TokenPool;
};

let configured: TokenPool | undefined;
/** Epoch ms each held account is left alone until, from a refusal that named its reset. */
let held = new Map<string, number>();
/** The tokens the last pick could read, by account and digest, for a refusal to match against. */
let readable: { account: string; digest: string }[] = [];
let kept: { at: number; pick: Promise<PoolPick | undefined> } | undefined;

/**
 * Names the pool every launch picks from, or clears it with undefined: a run's
 * settings (src/main/runSettings.ts) or the app's saved pool
 * (`claudeTokenPoolStore.ts`). It stands in for the one program that prints a
 * token (`claudeSetupTokenCommand`).
 */
export function configureClaudeTokenPool(pool: TokenPool | undefined): void {
  configured = pool && pool.tokens.length > 0 ? pool : undefined;
  kept = undefined;
  held = new Map(Object.entries(configured?.holds?.read() ?? {}));
  readable = [];
  registerSetupTokenPool(
    configured
      ? {
          read: async () => (await pooledPick())?.token,
          refuse: refusePoolToken,
          canStepPast: (token) => otherTokenFree(token, Date.now()),
          earliestReset,
          earliestOtherReset,
          login: configured.tokens
            .filter((t) => !t.paused)
            .map((t) => `${t.account}\0${t.file ?? t.ref ?? ""}`)
            .join("\n"),
        }
      : undefined,
  );
}

const isHeld = (account: string, now: number): boolean => (held.get(account) ?? 0) > now;

function keepHolds(pool: TokenPool, now: number): void {
  for (const [account, until] of held) if (until <= now) held.delete(account);
  try {
    pool.holds?.write(Object.fromEntries(held));
  } catch {
    // The hold stays in memory for this run: a failed write must not turn a spent token's
    // refusal into a failed stream, which would lose the step to the next token.
  }
}

/**
 * A turn on `token` was refused as spent until `cutOff.resetsAt`: that token
 * is left alone until then, and the answer is whether the pool has another
 * token a turn could run on. When it has, the refusal is the token's alone and
 * the caller must not hold the whole Claude account for it; when every token
 * is held, the account really has nothing to run on and the cut-off stands.
 * It answers from the tokens the last pick read, in the same tick the failure
 * arrives: a later turn may already be on its way by the time a fresh read of
 * protected storage finished.
 */
function refusePoolToken(token: string, cutOff: CutOff): boolean {
  const pool = configured;
  const now = Date.now();
  if (!pool || cutOff.class !== "no_headroom" || cutOff.model) return false;
  if (cutOff.resetsAt === undefined || cutOff.resetsAt <= now) return false;
  const digest = setupTokenDigest(token);
  const mine = readable.find((candidate) => candidate.digest === digest);
  if (!mine) return false;
  held.set(mine.account, cutOff.resetsAt);
  keepHolds(pool, now);
  kept = undefined;
  return readable.some(
    (candidate) => candidate.account !== mine.account && !isHeld(candidate.account, now),
  );
}

function otherTokenFree(token: string, now: number): boolean {
  const digest = setupTokenDigest(token);
  const mine = readable.find((candidate) => candidate.digest === digest);
  return (
    mine !== undefined &&
    readable.some(
      (candidate) => candidate.account !== mine.account && !isHeld(candidate.account, now),
    )
  );
}

function earliestOtherReset(token: string): number | undefined {
  const now = Date.now();
  const digest = setupTokenDigest(token);
  const mine = readable.find((candidate) => candidate.digest === digest);
  const others = readable.filter((candidate) => candidate.account !== mine?.account);
  if (!mine || others.length === 0 || others.some((c) => !isHeld(c.account, now))) return undefined;
  return Math.min(...others.map((c) => held.get(c.account) ?? Infinity));
}

function earliestReset(): number | undefined {
  const now = Date.now();
  if (readable.length === 0 || readable.some((candidate) => !isHeld(candidate.account, now)))
    return undefined;
  return Math.min(...readable.map((candidate) => held.get(candidate.account) ?? Infinity));
}

export function claudeTokenPoolConfigured(): boolean {
  return configured !== undefined;
}

/** The smallest share left across a reading's windows: the one that stops the account first. */
export function headroomOf(outcome: ProviderOutcome): number | undefined {
  if (outcome.status !== "ok") return undefined;
  const shares = outcome.windows
    .map((window) => window.percentRemaining)
    .filter((share): share is number => typeof share === "number" && Number.isFinite(share));
  return shares.length > 0 ? Math.min(...shares) : undefined;
}

/**
 * Plenty first, most left first; then accounts that cannot be read, in the
 * settings' order, because nothing says they are spent; then accounts known
 * to be spent, the one with the most left first. The settings' order breaks
 * every tie.
 */
function rank(headroom: number | undefined): number {
  if (headroom === undefined) return 1;
  return headroom > 0 ? 0 : 2;
}

const tokenValue = async (
  pool: TokenPool,
  entry: PoolToken,
  read: (path: string) => Promise<string>,
): Promise<string | undefined> => {
  try {
    if (entry.file === undefined) {
      const value = await pool.secret?.(entry.account);
      return value === undefined ? undefined : parseSetupToken(value);
    }
    return parseSetupToken(await read(entry.file));
  } catch {
    // A file that is gone or unreadable is a token not in the pool today; the next one is tried.
    return undefined;
  }
};

/** The token a turn runs on, and the account it belongs to; undefined when none is readable. */
export async function pickPoolToken(options: ReadPoolOptions = {}): Promise<PoolPick | undefined> {
  const pool = options.pool ?? configured;
  if (!pool) return undefined;
  const read = options.readFile ?? ((path: string) => readFile(path, "utf8"));
  const found = (
    await Promise.all(
      pool.tokens.map(async (entry, index) => ({
        entry,
        index,
        token: entry.paused ? undefined : await tokenValue(pool, entry, read),
      })),
    )
  ).flatMap((candidate) =>
    candidate.token === undefined ? [] : [{ ...candidate, token: candidate.token }],
  );
  readable = found.map((candidate) => ({
    account: candidate.entry.account,
    digest: setupTokenDigest(candidate.token),
  }));
  if (found.length === 0) return undefined;
  const now = (options.now ?? Date.now)();
  // A token held until its reset is left alone while another can run; with
  // every one held the turn runs on the one that resets first and fails as it did.
  const open = found.filter((candidate) => !isHeld(candidate.entry.account, now));
  const usable =
    open.length > 0
      ? open
      : [
          [...found].sort(
            (a, b) => (held.get(a.entry.account) ?? 0) - (held.get(b.entry.account) ?? 0),
          )[0],
        ].flatMap((only) => (only ? [only] : []));
  const quota = pool.quota;
  if (!quota) {
    const first = usable[0];
    return first ? { account: first.entry.account, token: first.token } : undefined;
  }
  const ranked = await Promise.all(
    usable.map(async (candidate) => {
      const view = await quota.view(candidate.entry.account);
      return { ...candidate, view, headroom: headroomOf(view.outcome) };
    }),
  );
  if (pool.rule === "order") {
    const reserve = pool.reservePercent ?? DEFAULT_RESERVE_PERCENT;
    // Unread allowance is not known spent, so the token keeps its place in the order. A token
    // inside its reserve gives way to the next one with more; when every one is inside it, the
    // order runs on to empty, and only then does the most-left ranking take over.
    const roomy = ranked.find((c) => c.headroom === undefined || c.headroom > reserve);
    const left = roomy ?? ranked.find((c) => c.headroom === undefined || c.headroom > 0);
    if (left) return { account: left.entry.account, token: left.token, view: left.view };
  }
  ranked.sort(
    (a, b) =>
      rank(a.headroom) - rank(b.headroom) ||
      (b.headroom ?? 0) - (a.headroom ?? 0) ||
      a.index - b.index,
  );
  const best = ranked[0];
  return best ? { account: best.entry.account, token: best.token, view: best.view } : undefined;
}

/**
 * The pick, kept for `SETUP_TOKEN_CACHE_MS` like a program's answer: health
 * is asked for often. Health and a launch each ask, so a keeping-time boundary can fall
 * between them and the two see different tokens; the account's login stamp is one across
 * the pool for that reason (`setupTokenLogin`).
 */
async function pooledPick(options: ReadPoolOptions = {}): Promise<PoolPick | undefined> {
  const at = (options.now ?? (() => Date.now()))();
  if (kept && at - kept.at < SETUP_TOKEN_CACHE_MS) return kept.pick;
  const pick = pickPoolToken(options);
  const mine = { at, pick };
  kept = mine;
  // A pick that finds nothing is not kept: a token file that appears is used on the next ask.
  void pick.then((made) => {
    if (made === undefined && kept === mine) kept = undefined;
  });
  return pick;
}

/** The reading for the account the pool is on now, for its row in Settings. */
export async function poolQuotaReading(
  options: ReadPoolOptions = {},
): Promise<ProviderOutcome | undefined> {
  const quota = configured?.quota;
  if (!quota) return undefined;
  const picked = (await pooledPick(options))?.view;
  if (picked) return picked.outcome;
  // No token file is readable today; the snapshot still answers for the first account.
  const first = configured?.tokens[0];
  return first ? (await quota.view(first.account)).outcome : undefined;
}

/**
 * The Claude allowance a home's row shows, supplied from outside
 * (`outsideReading`, src/core/quota/fetchQuota.ts): the pool's snapshot when
 * a pool names a quota source, else the file or program a run's settings
 * name, else nothing, and then the usage endpoint is asked as before. While
 * a pool names a source this machine never asks the usage endpoint, nor
 * resolves a credential for it: the one machine that measures does.
 */
export async function claudeOutsideReading(now: number): Promise<ProviderOutcome | undefined> {
  return (await poolQuotaReading({ now: () => now })) ?? readClaudeQuotaSource({ now: () => now });
}
