import { z } from "zod";
import type { AccountUseWhen } from "./accountUseWhen";
import type { QuotaWindowView } from "./quota";
import { windowSignals } from "./quotaSignals";

/**
 * Weekly pace (docs/fork_weekly-pace.md): while the captain's own Claude logins
 * have together used more of the week than has gone, work nobody asked for
 * waits to start. Everything here is pure; `src/core/pace/` gathers the facts.
 */

const HOUR_MS = 3_600_000;
const WEEK_MS = 7 * 24 * HOUR_MS;
/** Within this many points of the even line, pooled use counts as on it. */
const DEADBAND = 1;
/** How long before a reset allowance about to expire releases held work. */
export const EXPIRING_WINDOW_MS = 48 * HOUR_MS;
/** How much more than the other work's likely use must be left to count as expiring. */
const EXPIRING_MARGIN = 1.1;
export const USE_SAMPLES_KEPT_MS = 72 * HOUR_MS;
/** Pacing never begins before this: 2026-12-28 00:00 in the US Pacific time zone. */
export const PACING_NOT_BEFORE_MS = Date.UTC(2026, 11, 28, 8);

export const weeklyPaceSettingSchema = z.strictObject({
  on: z.boolean(),
  /** While in the future, nothing waits. */
  useAllUntil: z.number().int().positive().optional(),
});
export type WeeklyPaceSetting = z.infer<typeof weeklyPaceSettingSchema>;
export const DEFAULT_WEEKLY_PACE: WeeklyPaceSetting = { on: true };

/** A change to the switch or to Use it all until; null takes the time away. */
export const weeklyPaceChangeSchema = z
  .strictObject({
    on: z.boolean().optional(),
    useAllUntil: z.iso.datetime({ offset: true }).nullable().optional(),
  })
  .refine((change) => change.on !== undefined || change.useAllUntil !== undefined);
export type WeeklyPaceChange = z.infer<typeof weeklyPaceChangeSchema>;

/** What Settings and the first mate read of the pace now. */
export const weeklyPaceViewSchema = z.strictObject({
  on: z.boolean(),
  useAllUntil: z.number().optional(),
  /** When pacing begins, once a reading has said when a week resets. */
  begins: z.number().optional(),
  /** Both absent while a counted login has no current reading. */
  usedPercent: z.number().optional(),
  gonePercent: z.number().optional(),
  /** How many Claude logins are counted. */
  logins: z.number().int(),
  expiring: z.boolean(),
  holding: z.boolean(),
  /** How many tasks wait for pace now. */
  waiting: z.number().int(),
});
export type WeeklyPaceView = z.infer<typeof weeklyPaceViewSchema>;

/** Percent of its week each login had used at `at`, by login. */
export const useSampleSchema = z.strictObject({
  at: z.number(),
  used: z.record(z.string(), z.number()),
});
export type UseSample = z.infer<typeof useSampleSchema>;

export const paceRecordSchema = z.strictObject({
  begins: z.number().optional(),
  samples: z.array(useSampleSchema),
  /**
   * The newest pace read from current readings, `at` the oldest of them was
   * measured. Readings live in memory, so this stands in after a restart, or
   * while one login has none, until it is as old as a stale reading.
   */
  last: z
    .strictObject({
      at: z.number(),
      usedPercent: z.number(),
      gonePercent: z.number(),
      ahead: z.boolean(),
      logins: z.number().int(),
    })
    .optional(),
});
export type PaceRecord = z.infer<typeof paceRecordSchema>;

export function aheadOfPace(usedPercent: number, gonePercent: number): boolean {
  return usedPercent - gonePercent > DEADBAND;
}

/** A condition that saves allowance for something, not one that only says who may spend it. */
function keepsAllowanceBack(c: AccountUseWhen["when"][number]): boolean {
  return c.k !== "agents" && !(c.k === "only" && c.who === "crew");
}

/**
 * Whether a Use when rule only ever limits how many agents run, or names the
 * work that waits here anyway. Any other condition keeps allowance back for
 * something, so that login's use says nothing about what follow-ups may spend.
 */
export function ruleNeverRations(rule: AccountUseWhen | undefined): boolean {
  if (!rule) return true;
  return rule.use === "rules" && !rule.when.some(keepsAllowanceBack);
}

/** One Claude account row on one computer, as the pace rule reads it. */
export type PaceAccount = {
  /** The provider's identity for the sign-in: the same login on two computers is one. */
  login: string;
  rule: AccountUseWhen | undefined;
  /** Its weekly window, only when the reading is current. */
  week?: QuotaWindowView;
  measuredAt?: number;
};

export type PaceLogin = { login: string; week?: QuotaWindowView; measuredAt?: number };

/**
 * The logins pacing counts. A login counts only when no row of it rations it
 * by anything but who may use it at all: a share, hours or away rule anywhere
 * holds allowance back, and a login that is only when the captain says on
 * every computer is never picked. Its reading is the newest any row has.
 */
export function countedLogins(accounts: readonly PaceAccount[]): PaceLogin[] {
  const byLogin = new Map<string, PaceAccount[]>();
  for (const account of accounts)
    byLogin.set(account.login, [...(byLogin.get(account.login) ?? []), account]);
  return [...byLogin].flatMap(([login, rows]) => {
    const rationed = rows.some((row) => row.rule?.when.some(keepsAllowanceBack));
    if (rationed || !rows.some((row) => ruleNeverRations(row.rule))) return [];
    const newest = rows
      .filter((row) => row.week)
      .sort((a, b) => (b.measuredAt ?? 0) - (a.measuredAt ?? 0))[0];
    if (!newest?.week) return [{ login }];
    const { week, measuredAt } = newest;
    return [{ login, week, ...(measuredAt !== undefined ? { measuredAt } : {}) }];
  });
}

export type PooledPace = {
  usedPercent: number;
  gonePercent: number;
  ahead: boolean;
  /** How many logins the two percentages are the mean of. */
  logins: number;
};

/** Undefined while any counted login has no reading to trust, so that nothing waits. */
export function pooledPace(logins: readonly PaceLogin[], now: number): PooledPace | undefined {
  if (logins.length === 0) return undefined;
  let used = 0;
  let gone = 0;
  for (const { week } of logins) {
    if (!week) return undefined;
    const signals = windowSignals(week, now);
    if (signals.kind === "unmeasurable") return undefined;
    if (signals.kind === "untriggered") continue;
    used += 100 - (week.percentRemaining ?? 100);
    gone += signals.elapsedPercent;
  }
  const usedPercent = used / logins.length;
  const gonePercent = gone / logins.length;
  return {
    usedPercent,
    gonePercent,
    ahead: aheadOfPace(usedPercent, gonePercent),
    logins: logins.length,
  };
}

/** Each counted login's percent used, or undefined when none has a reading. */
export function sampleOfUse(logins: readonly PaceLogin[], at: number): UseSample | undefined {
  const used: Record<string, number> = {};
  for (const { login, week } of logins)
    if (week?.percentRemaining !== undefined) used[login] = 100 - week.percentRemaining;
  return Object.keys(used).length ? { at, used } : undefined;
}

/**
 * Points (percent of one login's week) used per hour over the last 48 hours.
 * The hours the samples do not cover count at `weekRate`, so a short record
 * cannot swing the answer. A fall is a reset, not use, so only rises count.
 */
function recentRate(samples: readonly UseSample[], now: number, weekRate: number): number {
  const recent = samples.filter((s) => now - s.at <= EXPIRING_WINDOW_MS);
  let points = 0;
  for (let i = 1; i < recent.length; i++)
    for (const [login, used] of Object.entries(recent[i]!.used)) {
      const before = recent[i - 1]!.used[login];
      if (before !== undefined && used > before) points += used - before;
    }
  const covered = recent.length ? recent.at(-1)!.at - recent[0]!.at : 0;
  const uncovered = EXPIRING_WINDOW_MS - covered;
  return (points + weekRate * (uncovered / HOUR_MS)) / (EXPIRING_WINDOW_MS / HOUR_MS);
}

/**
 * Whether allowance is about to expire unused: logins resetting within 48
 * hours have more left than the other work is likely to use before then.
 * The burn pool reads this same answer.
 */
export function allowanceExpiring(
  logins: readonly PaceLogin[],
  samples: readonly UseSample[],
  now: number,
): boolean {
  let left = 0;
  let longest = 0;
  let weekRate = 0;
  for (const { week } of logins) {
    if (week?.resetsAtMs === undefined || week.percentRemaining === undefined) continue;
    const toReset = week.resetsAtMs - now;
    const gone = WEEK_MS - toReset;
    if (gone > 0) weekRate += (100 - week.percentRemaining) / (gone / HOUR_MS);
    if (toReset <= 0 || toReset > EXPIRING_WINDOW_MS) continue;
    left += week.percentRemaining;
    longest = Math.max(longest, toReset);
  }
  if (longest === 0) return false;
  const rate = recentRate(samples, now, weekRate);
  return left > rate * (longest / HOUR_MS) * EXPIRING_MARGIN;
}

/**
 * When pacing begins: the first weekly reset after `now` among the logins,
 * moved on by whole weeks until it is not before `PACING_NOT_BEFORE_MS`.
 */
export function pacingBegins(logins: readonly PaceLogin[], now: number): number | undefined {
  const resets = logins.flatMap(({ week }) => {
    const at = week?.resetsAtMs;
    if (at === undefined || at <= now) return [];
    const weeks = Math.max(0, Math.ceil((PACING_NOT_BEFORE_MS - at) / WEEK_MS));
    return [at + weeks * WEEK_MS];
  });
  return resets.length ? Math.min(...resets) : undefined;
}
