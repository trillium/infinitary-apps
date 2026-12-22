import type { WorkKind } from "@shared/accountUseWhen";
import {
  changeFableAccount,
  type FableAccountChange,
  type FableAccountSetting,
  type FableAccountView,
  fableAccountView,
  fableAllows,
  fableHolder,
  fableLeftIn,
  fableTick,
  fableWindowSpent,
  isFableModel,
  loginKey,
} from "@shared/fableAccount";
import { type Said, said } from "@shared/i18n/said";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { QuotaProviderView, QuotaSnapshotView } from "@shared/quota";
import type { ComputerSignIns } from "@shared/signIns";
import type { AccountVault } from "../pi/accountVault";
import { allowanceRowProviderOf } from "../quota/catalog";
import type { DecisionStore } from "../storage/decisionStore";

/**
 * The Fable account at the home (docs/use-when.md, "The Fable account"):
 * which Claude logins the fleet holds, which of them holds Fable now, the
 * weekly swap that moves it, and the one change Settings and the first mate
 * make. The rule itself is `src/shared/fableAccount.ts`; every computer's
 * account pick reads the holder (`AccountSelectorOptions.fable`).
 */

/** What the Fable account rule reads of one computer's accounts (docs/use-when.md, "The Fable account"). */
export type AccountLogins = {
  /** The login the account is signed in as, comparable across computers (`loginKey`); undefined when unknown. */
  signedInAs(accountId: string): string | undefined;
  /** The models a spent allowance holds on the account now, by id (`ModelHoldBook.standing`). */
  heldModelIds(accountId: string): readonly string[];
};

/** What the Fable account rule reads of one computer's account pick (`AccountSelectorOptions`). */
export type FableRuleOptions = {
  /** The login that alone serves Fable now, by `loginKey`; undefined while the rule does not narrow. */
  fable?: () => string | undefined;
  logins?: AccountLogins;
  quota: { latest(): QuotaSnapshotView | undefined };
  decisions: Pick<DecisionStore, "latestRouting">;
  now?: () => number;
};

/**
 * Whether the Fable account rule lets the account serve `model` of
 * `piProviderId`: while a login holds Fable, a Claude model of Fable runs
 * only on accounts signed in as it, and every other Claude model only on
 * the others, or on it too once its own Fable allowance is spent. Any other
 * provider, a pick that names no model, and the first mate's own work,
 * which is the captain's pick, are never read.
 */
export function fableAllowsOn(
  options: FableRuleOptions,
  accountId: string,
  piProviderId: string,
  model: string | undefined,
  kind: WorkKind,
  readings?: readonly QuotaProviderView[],
): boolean {
  if (model === undefined || piProviderId !== CLAUDE_PROVIDER_ID || kind === "firstmate")
    return true;
  const holder = options.fable?.();
  if (!holder) return true;
  const login = options.logins?.signedInAs(accountId);
  // Only the holder's own Fable allowance is read, and only for a model that is not Fable.
  const spent =
    login === holder && !isFableModel(model) && fableSpentOn(options, accountId, readings);
  return fableAllows(holder, login, model, spent);
}

/**
 * Whether the Fable account rule lets the account go on serving the model
 * the task's newest routing named, so a running conversation lets go at its
 * next turn once the Fable login moves.
 */
export function fableAllowsTaskOn(
  options: FableRuleOptions,
  accountId: string,
  taskId: string,
): boolean {
  const latest = options.decisions.latestRouting(taskId);
  if (!latest?.provider || !latest.model) return true;
  return fableAllowsOn(options, accountId, latest.provider, latest.model, "crew");
}

/**
 * Whether the account's own Fable allowance is spent: a spent allowance
 * holds a Fable model on it, or its reading's own Fable window is spent
 * with its reset still ahead.
 */
export function fableSpentOn(
  options: FableRuleOptions,
  accountId: string,
  readings?: readonly QuotaProviderView[],
): boolean {
  if (options.logins?.heldModelIds(accountId).some(isFableModel)) return true;
  const quotaId = allowanceRowProviderOf(CLAUDE_PROVIDER_ID);
  const row = (readings ?? options.quota.latest()?.providers)?.find(
    (reading) => reading.accountId === accountId && reading.provider === quotaId,
  );
  return row !== undefined && fableWindowSpent(row.windows, options.now?.() ?? Date.now());
}

/** What the Fable account reads of the home's own accounts and allowance. */
export type FableHome = {
  list(): { id: string; providerId: string; label: string; enabled: boolean }[];
  signedInAs(accountId: string): string | undefined;
  readings(): readonly QuotaProviderView[];
};

/**
 * The home's own accounts' logins and held models (`AccountLogins`): the
 * email its client named or its setup token's login, else its label.
 */
export function vaultLogins(
  vault: Pick<AccountVault, "get" | "identitySync" | "setupTokens" | "modelHolds">,
): AccountLogins {
  return {
    signedInAs: (accountId) => {
      const account = vault.get(accountId);
      if (!account) return undefined;
      return loginKey({
        identity: vault.identitySync(accountId),
        tokenLogin: vault.setupTokens.rowFacts(accountId).tokenLogin?.login,
        label: account.label,
      });
    },
    heldModelIds: (accountId) => vault.modelHolds.standing(accountId).map((hold) => hold.model),
  };
}

/** Each computer that runs work, as it last said its sign-ins. */
export type FableComputers = () => readonly { signIns?: ComputerSignIns | null | undefined }[];

const CLAUDE_QUOTA = allowanceRowProviderOf(CLAUDE_PROVIDER_ID);

/** Every Claude account that is on, here and on each computer, with its login and reading. */
function claudeAccounts(
  home: FableHome,
  computers: FableComputers,
): { login: string; reading?: QuotaProviderView | undefined }[] {
  const here = home
    .list()
    .filter((account) => account.enabled && account.providerId === CLAUDE_PROVIDER_ID)
    .flatMap((account) => {
      const login = home.signedInAs(account.id);
      if (!login) return [];
      const reading = home
        .readings()
        .find((row) => row.accountId === account.id && row.provider === CLAUDE_QUOTA);
      return [{ login, reading }];
    });
  const there = computers().flatMap((computer) => {
    const signIns = computer.signIns;
    if (!signIns) return [];
    return signIns.accounts
      .filter((account) => account.enabled && account.providerId === CLAUDE_PROVIDER_ID)
      .flatMap((account) => {
        const login = loginKey({
          identity: account.identity,
          tokenLogin: account.tokenLogin?.login,
          label: account.label,
        });
        if (!login) return [];
        const reading = signIns.quota?.providers.find(
          (row) => row.accountId === account.id && row.provider === CLAUDE_QUOTA,
        );
        return [{ login, reading }];
      });
  });
  return [...here, ...there];
}

export type FableAccount = {
  /** Every Claude login that is on, on every computer, sorted. */
  logins(): string[];
  /**
   * The login that alone serves Fable, or undefined while the rule does not
   * hold, as the newest clock step or change found it.
   */
  holder(): string | undefined;
  view(): FableAccountView;
  /**
   * One change from Settings or the first mate. A login that no computer's
   * Claude account is signed in as is refused, naming the logins there are.
   */
  change(change: FableAccountChange): FableAccountView;
  /** The clock's step: chooses a login, or swaps one held a whole week; says so on the feed. */
  tick(): void;
};

export function createFableAccount(options: {
  settings: {
    fableAccount(): FableAccountSetting;
    setFableAccount(setting: FableAccountSetting): void;
  };
  home: FableHome;
  computers: FableComputers;
  now: () => number;
  /** A feed line, as the app's own words. */
  note: (fact: Said) => void;
}): FableAccount {
  const accounts = () => claudeAccounts(options.home, options.computers);
  const logins = () => [...new Set(accounts().map((account) => account.login))].sort();
  /** The most Fable left any account signed in as `login` reads, or undefined with no Fable window. */
  const fableLeft = (login: string) => {
    const left = accounts()
      .filter((account) => account.login === login && account.reading)
      .map((account) => fableLeftIn(account.reading?.windows ?? []))
      .filter((value): value is number => value !== undefined);
    return left.length > 0 ? Math.max(...left) : undefined;
  };
  const view = () => fableAccountView(options.settings.fableAccount(), logins());
  // Every account pick reads the holder, many times a turn, so it is worked
  // out at each clock step and change and kept between them: a sign-in or
  // sign-out reaches the rule within one step.
  let held: { login: string | undefined } | undefined;
  const resolve = () => {
    held = { login: fableHolder(options.settings.fableAccount(), logins()) };
    return held.login;
  };
  const tick = () => {
    const before = options.settings.fableAccount();
    const moved = fableTick(before, logins(), options.now(), fableLeft);
    if (moved) {
      options.settings.setFableAccount(moved.next);
      const account = moved.next.login as string;
      // Whole weeks can bring Fable back to the login that held it: its week moves on, and nothing moved to say.
      if (account !== before.login)
        options.note(
          moved.moved === "swapped" && before.login
            ? said("feedFableSwapped", { account, previous: before.login })
            : said("feedFableChosen", { account }),
        );
    }
    resolve();
  };
  return {
    logins,
    holder: () => (held ? held.login : resolve()),
    view,
    change: (change) => {
      const all = logins();
      if ("login" in change && !all.includes(change.login))
        throw new Error(
          // i18n-exempt: a refusal answered to the first mate's model or Settings' own check, never a person's first read
          `No Claude account is signed in as ${change.login}. The logins there are: ${all.join(", ") || "none"}.`,
        );
      options.settings.setFableAccount(
        changeFableAccount(options.settings.fableAccount(), change, all, options.now()),
      );
      // Switched on with no login chosen, it chooses one now rather than at the next clock step.
      tick();
      return view();
    },
    tick,
  };
}

/** Registers the clock step that chooses the Fable login and swaps it each week. */
export function registerFableSwap(options: {
  ticker: { register(name: string, period: number, run: () => Promise<void>): void };
  period: number;
  fable: Pick<FableAccount, "tick">;
}): void {
  options.ticker.register("fable-account", options.period, async () => options.fable.tick());
}
