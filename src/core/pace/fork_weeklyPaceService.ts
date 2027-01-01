import {
  allowanceExpiring,
  countedLogins,
  type PaceAccount,
  type PaceLogin,
  type PooledPace,
  pacingBegins,
  pooledPace,
  sampleOfUse,
  USE_SAMPLES_KEPT_MS,
  type WeeklyPaceChange,
  type WeeklyPaceSetting,
} from "@shared/fork_weeklyPace";
import { PREMIUM_SLOT, starterSlots } from "@shared/modelSlots";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { type QuotaProviderView, READING_STALE_AFTER_MS } from "@shared/quota";
import { type AccountFacts, readingNow } from "../computers/accountFacts";
import { CLAUDE_MODELS } from "../claude/claudeModels";
import { accountKeyOn } from "../placed/placedAccounts";
import type { SettingsStore } from "../storage/settingsStore";

/**
 * The Claude models crew builds run on: the shipped catalog without the on-demand
 * (premium) starters. A login counts toward the pace only when the account model rules
 * let some account on it run one; a login kept to Fable alone cannot build, so its
 * leftover is neither allowance builds can spend nor allowance expiring.
 */
const BUILD_MODELS = CLAUDE_MODELS.filter(
  (model) => !starterSlots(CLAUDE_PROVIDER_ID, model.id).includes(PREMIUM_SLOT),
).map((model) => ({ provider: CLAUDE_PROVIDER_ID, id: model.id }));

/** How often a use reading is kept for the 48-hour rate. */
const SAMPLE_EVERY_MS = 3_600_000;
/** How much newer a reading must be to save a pace that says the same. */
const KEEP_EVERY_MS = 300_000;

export type WeeklyPaceRead = {
  setting: WeeklyPaceSetting;
  /** When pacing begins, once a reading has said when a week resets. */
  begins?: number;
  pooled?: PooledPace;
  /** How many Claude logins are counted. */
  logins: number;
  /** Held work starts: what is left would otherwise go unused. */
  expiring: boolean;
  /** Work nobody asked for waits to start. */
  holding: boolean;
};

export type WeeklyPaceSources = {
  /** One computer's account facts, the home's for null (`AccountSelectors.facts`). */
  facts: (deviceId: string | null) => AccountFacts | null;
  computers: () => readonly string[];
  /** Whether the account model rules let the account key (`accountKeyOn`) run the model (`AccountModelLimits.allows`). */
  mayRun: (accountKey: string, model: { provider: string; id: string }) => boolean;
  settings: Pick<
    SettingsStore,
    "accountUseWhen" | "weeklyPace" | "setWeeklyPace" | "paceRecord" | "setPaceRecord"
  >;
  now: () => number;
};

/** Reads the pace of the captain's own Claude logins (docs/fork_weekly-pace.md). */
export class WeeklyPaceService {
  constructor(private readonly sources: WeeklyPaceSources) {}

  /** The pace now. Also keeps the hourly use reading and, once, when pacing begins. */
  read(): WeeklyPaceRead {
    const now = this.sources.now();
    const setting = this.sources.settings.weeklyPace();
    const logins = this.logins(now);
    const record = this.sources.settings.paceRecord();
    const begins = record.begins ?? pacingBegins(logins, now);
    const newest = record.samples.at(-1);
    const sample =
      !newest || now - newest.at >= SAMPLE_EVERY_MS ? sampleOfUse(logins, now) : undefined;
    const samples = sample
      ? [...record.samples.filter((s) => now - s.at <= USE_SAMPLES_KEPT_MS), sample]
      : record.samples;
    const current = pooledPace(logins, now);
    const kept =
      record.last && now - record.last.at <= READING_STALE_AFTER_MS ? record.last : undefined;
    const measured = Math.min(...logins.map((login) => login.measuredAt ?? now));
    const last =
      current && (!kept || current.ahead !== kept.ahead || measured - kept.at >= KEEP_EVERY_MS)
        ? { ...current, at: measured }
        : record.last;
    if (sample || begins !== record.begins || last !== record.last)
      this.sources.settings.setPaceRecord({
        ...(begins ? { begins } : {}),
        samples,
        ...(last ? { last } : {}),
      });
    const restored = kept
      ? {
          usedPercent: kept.usedPercent,
          gonePercent: kept.gonePercent,
          ahead: kept.ahead,
          logins: kept.logins,
        }
      : undefined;
    const pooled = current ?? restored;
    const expiring = allowanceExpiring(logins, samples, now);
    const holding =
      setting.on &&
      (setting.useAllUntil ?? 0) <= now &&
      begins !== undefined &&
      now >= begins &&
      pooled?.ahead === true &&
      !expiring;
    return {
      setting,
      ...(begins !== undefined ? { begins } : {}),
      ...(pooled ? { pooled } : {}),
      logins: current ? logins.length : (pooled?.logins ?? logins.length),
      expiring,
      holding,
    };
  }

  /** Saves a change to the switch or to Use it all until. */
  change(change: WeeklyPaceChange): void {
    const { useAllUntil, on } = this.sources.settings.weeklyPace();
    const until =
      change.useAllUntil === undefined
        ? useAllUntil
        : change.useAllUntil === null
          ? undefined
          : Date.parse(change.useAllUntil);
    this.sources.settings.setWeeklyPace({
      on: change.on ?? on,
      ...(until !== undefined ? { useAllUntil: until } : {}),
    });
  }

  private logins(now: number): PaceLogin[] {
    const rules = this.sources.settings.accountUseWhen();
    const accounts = [null, ...this.sources.computers()].flatMap((deviceId) => {
      const facts = this.sources.facts(deviceId);
      const reading = readingNow(facts?.quota, now);
      return (facts?.accounts ?? []).flatMap((account): PaceAccount[] => {
        // A token command or a gateway is someone's custom API, not the captain's own plan;
        // a setup token is the plan itself.
        const customApi = account.gateway || (account.access && account.access !== "setup-token");
        if (account.providerId !== CLAUDE_PROVIDER_ID || customApi) return [];
        if (!account.enabled || !account.connected || account.needsReauth) return [];
        const key = accountKeyOn(deviceId, account.id);
        if (!BUILD_MODELS.some((model) => this.sources.mayRun(key, model))) return [];
        const row: QuotaProviderView | undefined = reading?.providers.find(
          (p) => p.provider === "claude" && p.accountId === account.id,
        );
        const current = row?.status === "ok" && !row.stale;
        const week = current ? row.windows.find((w) => w.id === "seven_day") : undefined;
        const measuredAt = row?.measuredAt ?? reading?.fetchedAt;
        return [
          {
            login: (account.identity ?? account.tokenLogin?.login ?? account.label).toLowerCase(),
            rule: rules[key],
            ...(week ? { week } : {}),
            ...(measuredAt !== undefined ? { measuredAt } : {}),
          },
        ];
      });
    });
    return countedLogins(accounts);
  }
}
