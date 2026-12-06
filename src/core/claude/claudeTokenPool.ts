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
 * protected storage, beside the account it belongs to. A run's settings pick the
 * one with the most allowance left (`most-left`); the saved pool's default is
 * the person's own order (`order`), until a token is nearly spent. Allowance is
 * read from a quota source (`quotaSource.ts`), the snapshot one machine keeps
 * for all. With no source, or a source that is down, the tokens are unmetered
 * and the first readable one in the settings' order is used: a turn is never
 * held for a reading.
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
/** Accounts a pick passed over because their token could not be read; a later pick that reads one clears it, and so does setting the pool up again. */
let unreadable = new Set<string>();
/** The accounts of the tokens a pick has read, by digest, for a refusal to match against; only the tokens a turn ran on are ever read. */
let known = new Map<string, string>();
let kept: { at: number; pick: Promise<PoolPick | undefined> } | undefined;
/** Where the registered pool came from, so Settings can tell a run's pool from the one the person saved. */
let poolSource: "run" | "saved" | undefined;

/** Whether the pool in use is the one saved in Settings rather than a run's own. */
export function claudeTokenPoolIsSaved(): boolean {
  return poolSource === "saved";
}

/**
 * Names the pool every launch picks from, or clears it with undefined: a run's
 * settings (src/main/runSettings.ts) or the app's saved pool
 * (`claudeTokenPoolStore.ts`). It stands in for the one program that prints a
 * token (`claudeSetupTokenCommand`).
 */
export function configureClaudeTokenPool(
  pool: TokenPool | undefined,
  source: "run" | "saved" = "run",
): void {
  poolSource = pool && pool.tokens.length > 0 ? source : undefined;
  const before = new Map((configured?.tokens ?? []).map((t) => [t.account, t.file ?? t.ref]));
  configured = pool && pool.tokens.length > 0 ? pool : undefined;
  kept = undefined;
  // A save or an add configures the pool again while a refusal can still be on its way: the
  // tokens already read and the holds of accounts still in the pool carry over. A replaced token
  // has a new file or ref, and its hold belonged to the old value.
  const accounts = new Set((configured?.tokens ?? []).map((entry) => entry.account));
  const sameToken = (account: string) =>
    configured?.tokens.some(
      (t) => t.account === account && (t.file ?? t.ref) === before.get(account),
    );
  const carriedHolds = [...held].filter(
    ([account, until]) => accounts.has(account) && sameToken(account) && until > Date.now(),
  );
  held = new Map([...carriedHolds, ...Object.entries(configured?.holds?.read() ?? {})]);
  known = new Map([...known].filter(([, account]) => accounts.has(account)));
  unreadable = new Set();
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
  const mine = known.get(setupTokenDigest(token));
  if (!mine) return false;
  held.set(mine, cutOff.resetsAt);
  keepHolds(pool, now);
  kept = undefined;
  return peersOf(mine).some((account) => !isHeld(account, now));
}

/**
 * The other tokens a turn could step to: the configured ones that are not paused and were not
 * passed over as unreadable by a pick. A token that cannot be read gives the resent turn nowhere
 * new to run, so once the pick has found one, a refusal with no other free token is the account's.
 */
function peersOf(account: string | undefined): string[] {
  return (configured?.tokens ?? [])
    .filter((entry) => !entry.paused && entry.account !== account && !unreadable.has(entry.account))
    .map((entry) => entry.account);
}

function otherTokenFree(token: string, now: number): boolean {
  const mine = known.get(setupTokenDigest(token));
  return mine !== undefined && peersOf(mine).some((account) => !isHeld(account, now));
}

function earliestOtherReset(token: string): number | undefined {
  const now = Date.now();
  const mine = known.get(setupTokenDigest(token));
  const others = peersOf(mine);
  if (!mine || others.length === 0 || others.some((account) => !isHeld(account, now)))
    return undefined;
  return Math.min(...others.map((account) => held.get(account) ?? Infinity));
}

function earliestReset(): number | undefined {
  const now = Date.now();
  const all = peersOf(undefined);
  if (all.length === 0 || all.some((account) => !isHeld(account, now))) return undefined;
  return Math.min(...all.map((account) => held.get(account) ?? Infinity));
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

/**
 * The token a turn runs on, and the account it belongs to; undefined when none
 * is readable. The account is chosen from the settings and the allowance
 * readings alone, and only then is that one token's value read: a token a
 * turn does not run on is never read, so a token file the person keeps for
 * another use is not opened, and protected storage is asked for one value. A
 * picked token that cannot be read is passed over for the next in the order.
 */
export async function pickPoolToken(options: ReadPoolOptions = {}): Promise<PoolPick | undefined> {
  const pool = options.pool ?? configured;
  if (!pool) return undefined;
  const read = options.readFile ?? ((path: string) => readFile(path, "utf8"));
  const now = (options.now ?? Date.now)();
  const entries = pool.tokens.flatMap((entry, index) => (entry.paused ? [] : [{ entry, index }]));
  if (entries.length === 0) return undefined;
  // A token held until its reset is left alone while another can run; when none of the open
  // ones can be read, or every one is held, the held ones are tried, the soonest reset first.
  const open = entries.filter((candidate) => !isHeld(candidate.entry.account, now));
  const heldFirst = entries
    .filter((candidate) => isHeld(candidate.entry.account, now))
    .sort((x, y) => (held.get(x.entry.account) ?? 0) - (held.get(y.entry.account) ?? 0));
  for (const group of [open, ...heldFirst.map((only) => [only])]) {
    if (group.length === 0) continue;
    const picked = await pickAmong(pool, group, read);
    if (picked) return picked;
  }
  return undefined;
}

type Candidate = { entry: PoolToken; index: number; view?: QuotaView; headroom?: number };

/**
 * The usable tokens in the order a turn tries them: the settings' order, or,
 * with a quota source, the rule's own ranking of the readings.
 */
async function orderAmong(
  pool: TokenPool,
  usable: Array<{ entry: PoolToken; index: number }>,
): Promise<Candidate[]> {
  const quota = pool.quota;
  if (!quota) return usable;
  const ranked: Candidate[] = await Promise.all(
    usable.map(async (candidate) => {
      const view = await quota.view(candidate.entry.account);
      return { ...candidate, view, headroom: headroomOf(view.outcome) };
    }),
  );
  const byMostLeft = (list: Candidate[]) =>
    [...list].sort(
      (a, b) =>
        rank(a.headroom) - rank(b.headroom) ||
        (b.headroom ?? 0) - (a.headroom ?? 0) ||
        a.index - b.index,
    );
  if (pool.rule !== "order") return byMostLeft(ranked);
  const reserve = pool.reservePercent ?? DEFAULT_RESERVE_PERCENT;
  // Unread allowance is not known spent, so the token keeps its place in the order. A token
  // inside its reserve gives way to the next one with more; when every one is inside it, the
  // order runs on to empty, and only then does the most-left ranking take over.
  const roomy = ranked.filter((c) => c.headroom === undefined || c.headroom > reserve);
  const left = ranked.filter(
    (c) => !roomy.includes(c) && (c.headroom === undefined || c.headroom > 0),
  );
  const spent = ranked.filter((c) => !roomy.includes(c) && !left.includes(c));
  return [...roomy, ...left, ...byMostLeft(spent)];
}

async function pickAmong(
  pool: TokenPool,
  usable: Array<{ entry: PoolToken; index: number }>,
  read: (path: string) => Promise<string>,
): Promise<PoolPick | undefined> {
  for (const candidate of await orderAmong(pool, usable)) {
    const token = await tokenValue(pool, candidate.entry, read);
    if (token === undefined) {
      unreadable.add(candidate.entry.account);
      continue;
    }
    unreadable.delete(candidate.entry.account);
    known.set(setupTokenDigest(token), candidate.entry.account);
    return {
      account: candidate.entry.account,
      token,
      ...(candidate.view ? { view: candidate.view } : {}),
    };
  }
  return undefined;
}

/**
 * The account the next turn runs on and why, for the pool's box in Settings.
 * It makes the pick's choice from the settings and the readings and reads no
 * token's value, so it never opens a file or asks protected storage; a token
 * the last pick could not read is passed over as that pick passed it.
 */
export type PoolNext = {
  account: string;
  /** `first` is the top of the order, with room; `most-left` the rule's own ranking; `passed` a token above it gave way (`because`). */
  why: "first" | "most-left" | "passed" | "every-held";
  passed?: { account: string; because: "held" | "spent" | "reserve" | "unreadable" };
  /** With `every-held`: the earliest reset among the held tokens, epoch ms. */
  resetsAt?: number;
  /** With `first`: a paused token listed above it, so it is first among the open ones only. */
  pausedAbove?: string;
  /** With `first`: an allowance source read more than the reserve left on this token, so "room left" is something read. */
  roomRead?: boolean;
  /** With `first`: its share read at or below the reserve (`reserve`) or empty (`spent`), and so did every open token's. */
  low?: "reserve" | "spent";
};

export async function poolNextOn(
  pool: TokenPool,
  now: number = Date.now(),
): Promise<PoolNext | undefined> {
  const entries = pool.tokens.flatMap((entry, index) => (entry.paused ? [] : [{ entry, index }]));
  const top = entries[0];
  if (!top) return undefined;
  const open = entries.filter(
    (c) => !isHeld(c.entry.account, now) && !unreadable.has(c.entry.account),
  );
  const heldOnes = entries.filter((c) => isHeld(c.entry.account, now));
  const ordered = open.length > 0 ? await orderAmong(pool, open) : [];
  const chosen = ordered[0];
  if (!chosen) {
    const soonest = [...heldOnes].sort(
      (x, y) => (held.get(x.entry.account) ?? 0) - (held.get(y.entry.account) ?? 0),
    )[0];
    if (!soonest) return undefined;
    return {
      account: soonest.entry.account,
      why: "every-held",
      resetsAt: held.get(soonest.entry.account) ?? 0,
    };
  }
  if (chosen.entry.account === top.entry.account) {
    if (pool.rule === "most-left" && pool.quota)
      return { account: chosen.entry.account, why: "most-left" };
    const pausedAbove = pool.tokens.slice(0, top.index).find((token) => token.paused)?.account;
    const reserve = pool.reservePercent ?? DEFAULT_RESERVE_PERCENT;
    // The order ran on past a token only when every open one was inside its reserve or empty.
    const low =
      chosen.headroom === undefined || chosen.headroom > reserve
        ? undefined
        : chosen.headroom <= 0
          ? "spent"
          : "reserve";
    return {
      account: chosen.entry.account,
      why: "first",
      ...(pausedAbove === undefined ? {} : { pausedAbove }),
      ...(chosen.headroom !== undefined && low === undefined ? { roomRead: true } : {}),
      ...(low === undefined ? {} : { low }),
    };
  }
  if (pool.rule !== "order" && pool.quota)
    return { account: chosen.entry.account, why: "most-left" };
  const reserve = pool.reservePercent ?? DEFAULT_RESERVE_PERCENT;
  let because: NonNullable<PoolNext["passed"]>["because"] = "unreadable";
  if (isHeld(top.entry.account, now)) because = "held";
  else if (!unreadable.has(top.entry.account)) {
    const reading = await orderAmong(pool, [top]);
    const headroom = reading[0]?.headroom;
    because =
      headroom !== undefined && headroom <= 0
        ? "spent"
        : headroom !== undefined && headroom <= reserve
          ? "reserve"
          : "unreadable";
  }
  return {
    account: chosen.entry.account,
    why: "passed",
    passed: { account: top.entry.account, because },
  };
}

/** The share left on each of the pool's tokens from its quota source, for the rows in Settings; absent when none is named or a reading is unknown. */
export async function poolLeftOn(pool: TokenPool): Promise<Record<string, number>> {
  const quota = pool.quota;
  if (!quota) return {};
  const found: Record<string, number> = {};
  await Promise.all(
    pool.tokens.map(async (entry) => {
      const share = headroomOf((await quota.view(entry.account)).outcome);
      if (share !== undefined) found[entry.account] = Math.round(share);
    }),
  );
  return found;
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
