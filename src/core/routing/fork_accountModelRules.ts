import {
  type AccountModelRules,
  type AccountModelRulesSaved,
  type AccountModelRulesView,
  type AccountModelsRequest,
  type AccountModelsRow,
  accountMayRun,
  type ModelOnlyOnRequest,
  modelPattern,
  patternId,
  patternNames,
  patternsOverlap,
} from "@shared/fork_accountModels";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { accountKeyOn, accountOnKey } from "../placed/accountKeys";
import type { AccountModelLimits } from "./fork_accountModelLimits";

/**
 * Changing and reading the account model rules (fork;
 * docs/fork_account-models.md): the requests behind the first mate's
 * `allowed-models` and `model-only-on` actions and the Settings line. An
 * account is named by its id, its name in Settings or its login email, and a
 * model by its id, its name, a family such as `claude-fable-*` or one word of
 * a family such as `fable`. Every refusal changes nothing and says what passes.
 */

type KnownModel = { provider: string; id: string; name?: string };

/** An account as a rule's change names it. */
export type RuleAccount = {
  id: string;
  providerId: string;
  label: string;
  /** Its login, where its client or its setup token says one. */
  login?: string | undefined;
};

/** One computer as a rule's change reads it through the computer port (`Computer`). */
export type RuleComputer = {
  /** Its accounts as they stand now; undefined while it has said none. */
  accounts: readonly RuleAccount[] | undefined;
  /** How words name it, such as "Mac mini"; undefined for the first mate's own computer. */
  who?: string | undefined;
  /** The same after a name, such as "on Mac mini". */
  where?: string | undefined;
};

export type AccountModelRuleDeps = {
  limits: AccountModelLimits;
  /** The first mate's own computer for null, or the computer that runs work with that id (`ComputerPort.at`). */
  at: (deviceId: string | null) => RuleComputer;
  /** The computers that run work, by id. */
  devices: () => readonly string[];
  /** Every model a provider is known to serve, on this computer or another. */
  known: (providerId: string) => readonly KnownModel[];
  /** The first mate's seat: its account on this computer and its model, when both are set. */
  seat: () => { accountId: string; model: { provider: string; id: string } } | undefined;
};

/**
 * A refusal's words: served to the first mate or a connected program, in
 * English. A window never shows them: the one change it makes, the switch,
 * is refused for a seat the view names (`seatKept`), which it words itself.
 */
export class ModelRuleRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelRuleRefused";
  }
}

function named(account: RuleAccount): string {
  const { login } = account;
  return `${account.label}${login && login !== account.label ? ` <${login}>` : ""} [id ${account.id}]`;
}

function namesOf(account: RuleAccount): string[] {
  return [account.login, account.label]
    .filter((word): word is string => Boolean(word))
    .map((word) => word.trim().toLowerCase());
}

export class AccountModelRuleChanges {
  constructor(private readonly deps: AccountModelRuleDeps) {}

  /** A computer as a refusal names it. */
  private place(computer: RuleComputer): string {
    // i18n-exempt: a tool answer served to the first mate or a connected program, in English
    return computer.who ?? "this computer";
  }

  /** What follows an account's name in a line: nothing for the first mate's own computer. */
  private suffix(computer: RuleComputer): string {
    return computer.where ? ` ${computer.where}` : "";
  }

  /** The Claude account a request names on one computer, or a refusal that lists what passes. */
  private account(name: string, computer: RuleComputer): RuleAccount {
    const rows = computer.accounts;
    const place = this.place(computer);
    // i18n-exempt: a tool answer served to the first mate or a connected program, in English
    if (!rows)
      throw new ModelRuleRefused(
        `${place} has not said which accounts it has, so it is out of reach or still connecting. Nothing changed. It passes once that computer is connected and lists the account.`,
      );
    const asked = name.trim();
    const claude = rows.filter((row) => row.providerId === CLAUDE_PROVIDER_ID);
    const byId = rows.filter((row) => row.id === asked);
    const matches =
      byId.length > 0 ? byId : rows.filter((row) => namesOf(row).includes(asked.toLowerCase()));
    const listed = (some: readonly RuleAccount[]) => some.map(named).join("; ") || "none";
    // i18n-exempt: a tool answer served to the first mate or a connected program, in English
    if (matches.length === 0)
      throw new ModelRuleRefused(
        `No account on ${place} is named "${asked}". Nothing changed. Name one of its Claude accounts by login email, name or id: ${listed(claude)}.`,
      );
    // i18n-exempt: a tool answer served to the first mate or a connected program, in English
    if (matches.length > 1)
      throw new ModelRuleRefused(
        `"${asked}" names ${matches.length} accounts on ${place}. Nothing changed. Pass the id of one: ${listed(matches)}.`,
      );
    const account = matches[0] as RuleAccount;
    // i18n-exempt: a tool answer served to the first mate or a connected program, in English
    if (account.providerId !== CLAUDE_PROVIDER_ID)
      throw new ModelRuleRefused(
        `${named(account)} is not a Claude account, and model rules cover Claude accounts only. Nothing changed. It passes for one of: ${listed(claude)}.`,
      );
    return account;
  }

  /** The saved form of a model a request names, for one provider. */
  private model(asked: string, providerId: string): string {
    const known = this.deps.known(providerId);
    const word = asked.trim();
    const slash = word.indexOf("/");
    const own = slash > 0 && word.slice(0, slash) === providerId ? word.slice(slash + 1) : word;
    const exact = known.find((model) => model.id === own);
    if (exact) return modelPattern(providerId, exact.id);
    const byName = known.filter((model) => model.name?.toLowerCase() === own.toLowerCase());
    if (byName.length === 1) return modelPattern(providerId, (byName[0] as KnownModel).id);
    const ids = known.map((model) => model.id).join(", ") || "none";
    if (own.endsWith("*") && !own.slice(0, -1).includes("*")) {
      const pattern = modelPattern(providerId, own);
      if (own.length > 1 && known.some((model) => patternNames(pattern, model))) return pattern;
      // i18n-exempt: a tool answer served to the first mate or a connected program, in English
      throw new ModelRuleRefused(
        `No model here starts with "${own.slice(0, -1)}". Nothing changed. It passes with a model id, a family such as claude-fable-*, or a name. Known: ${ids}.`,
      );
    }
    // One word of a family, such as "fable": every model whose id holds it between dashes.
    const part = own.toLowerCase();
    const families = new Set(
      /^[a-z0-9]+$/.test(part)
        ? known.flatMap((model) => {
            const at = `-${model.id}-`.indexOf(`-${part}-`);
            return at < 0 ? [] : [model.id.slice(0, at + part.length + 1)];
          })
        : [],
    );
    if (families.size === 1) return modelPattern(providerId, `${[...families][0]}*`);
    // i18n-exempt: a tool answer served to the first mate or a connected program, in English
    throw new ModelRuleRefused(
      families.size > 1
        ? `"${asked}" names more than one family of models (${[...families].map((family) => `${family}*`).join(", ")}). Nothing changed. Pass one of them.`
        : `No model here is named "${asked}". Nothing changed. It passes with a model id, a family such as claude-fable-*, or a name. Known: ${ids}.`,
    );
  }

  /** An account as a line names it, from its key at the home: its name, and where it is. */
  private labelOf(key: string): string {
    const on = accountOnKey(key);
    const computer = this.deps.at(on.deviceId);
    const account = computer.accounts?.find((row) => row.id === on.accountId);
    return account ? `${account.label}${this.suffix(computer)}` : key;
  }

  /** A saved rule that keeps a model to accounts, as an answer lists it. */
  private kept(rules: AccountModelRules, pattern: string): string {
    // i18n-exempt: a tool answer and an Activity line, fork-only words
    return `${patternId(pattern)} stays kept to ${(rules.only[pattern] ?? []).map((key) => this.labelOf(key)).join(", ")}`;
  }

  /** The first mate's seat, when these rules would keep its account from its model. */
  private seatKeptBy(rules: AccountModelRules) {
    const seat = this.deps.seat();
    return seat && !accountMayRun(rules, seat.accountId, seat.model).ok ? seat : undefined;
  }

  /** Refuses rules that would forbid the account and model the first mate answers on now. */
  private keepSeat(next: AccountModelRules): void {
    const seat = this.seatKeptBy(next);
    if (!seat) return;
    const account = this.deps.at(null).accounts?.find((row) => row.id === seat.accountId);
    // i18n-exempt: a tool answer served to the first mate or a connected program, in English
    throw new ModelRuleRefused(
      `Your first mate answers with ${seat.model.id} on ${account ? named(account) : seat.accountId}, which this rule would forbid. Nothing changed. It passes once the first mate's model (firstmate-model) or account (firstmate-account) is one the rule allows.`,
    );
  }

  setAccount(request: AccountModelsRequest): AccountModelRulesSaved {
    const deviceId = request.deviceId ?? null;
    const saved = this.deps.limits.saved();
    const accounts = { ...saved.accounts };
    // A rule kept for an account no computer lists any more is still cleared by its key.
    const kept = accountKeyOn(deviceId, request.account);
    const computer = this.deps.at(deviceId);
    const cleared = request.models === null && accounts[kept] !== undefined;
    const account = cleared ? undefined : this.account(request.account, computer);
    const key = account ? accountKeyOn(deviceId, account.id) : kept;
    const named = account ? `${account.label}${this.suffix(computer)}` : this.labelOf(kept);
    // The models other rules keep from this account whatever its own list says.
    const others = (patterns?: readonly string[]) =>
      Object.keys(saved.only)
        .filter((pattern) => !(saved.only[pattern] ?? []).includes(key))
        .filter((pattern) => !patterns || patterns.some((own) => patternsOverlap(own, pattern)))
        .map((pattern) => this.kept(saved, pattern));
    if (request.models === null) {
      // i18n-exempt: a tool answer served to the first mate or a connected program, in English
      if (accounts[key] === undefined)
        throw new ModelRuleRefused(
          `${named} has no models rule, so there was nothing to clear. Nothing changed.${others().length > 0 ? ` What still limits it: ${others().join("; ")}; model-only-on changes those.` : " No rule limits it."}`,
        );
      delete accounts[key];
    } else {
      accounts[key] = [
        ...new Set(
          request.models.map((model) => this.model(model, (account as RuleAccount).providerId)),
        ),
      ];
    }
    const next = { ...saved, accounts };
    // Clearing a list only widens what the account runs, so it is never the seat's refusal.
    if (request.models !== null && this.deps.limits.on()) this.keepSeat(next);
    this.deps.limits.save(next);
    const also = others(accounts[key]);
    return {
      view: this.view(),
      named,
      // i18n-exempt: an Activity line, fork-only words
      now: accounts[key]
        ? `only ${accounts[key].map(patternId).join(", ")}`
        : also.length > 0
          ? "every model it serves that no other rule keeps from it"
          : "every model it serves",
      ...(also.length > 0 ? { also: also.join("; ") } : {}),
    };
  }

  setOnly(request: ModelOnlyOnRequest): AccountModelRulesSaved {
    const saved = this.deps.limits.saved();
    const only = { ...saved.only };
    const pattern =
      request.accounts === null && only[request.model] !== undefined
        ? request.model
        : this.model(request.model, CLAUDE_PROVIDER_ID);
    // Another saved rule that names a model this one names: both hold, so such a model runs only where both allow.
    const covering = Object.keys(only)
      .filter((other) => other !== pattern && patternsOverlap(other, pattern))
      .map((other) => this.kept(saved, other));
    if (request.accounts === null) {
      // i18n-exempt: a tool answer served to the first mate or a connected program, in English
      if (only[pattern] === undefined)
        throw new ModelRuleRefused(
          `No rule is saved for ${patternId(pattern)} itself, so there was nothing to clear. Nothing changed.${covering.length > 0 ? ` These saved rules cover it and still hold: ${covering.join("; ")}. Clear one by passing its model exactly as written here.` : " No saved rule keeps it to named accounts."}`,
        );
      delete only[pattern];
      this.deps.limits.save({ ...saved, only });
      return {
        view: this.view(),
        named: patternId(pattern),
        // i18n-exempt: an Activity line, fork-only words
        now: covering.length > 0 ? "the accounts its other rules name" : "any account",
        ...(covering.length > 0 ? { also: covering.join("; ") } : {}),
      };
    }
    const rows = request.accounts.map((entry) => {
      const deviceId = entry.deviceId ?? null;
      const computer = this.deps.at(deviceId);
      const account = this.account(entry.account, computer);
      return {
        key: accountKeyOn(deviceId, account.id),
        label: `${account.label}${this.suffix(computer)}`,
      };
    });
    only[pattern] = [...new Set(rows.map((row) => row.key))];
    const next = { ...saved, only };
    if (this.deps.limits.on()) this.keepSeat(next);
    this.deps.limits.save(next);
    return {
      view: this.view(),
      named: patternId(pattern),
      // i18n-exempt: an Activity line, fork-only words
      now: `only ${[...new Set(rows.map((row) => row.label))].join(", ")}`,
      ...(covering.length > 0 ? { also: covering.join("; ") } : {}),
    };
  }

  /** Turns the rules on or off; on is refused while the saved rules would forbid the first mate's seat. */
  setOn(on: boolean): boolean {
    if (on && !this.deps.limits.on()) this.keepSeat(this.deps.limits.saved());
    this.deps.limits.setOn(on);
    return this.deps.limits.on();
  }

  view(): AccountModelRulesView {
    const rules = this.deps.limits.saved();
    const applied = this.deps.limits.rules();
    // An account its own list keeps from a model does not run it, whatever accounts the model is kept to.
    const runs = (key: string, pattern: string) =>
      rules.accounts[key]?.some((own) => patternsOverlap(own, pattern)) ?? true;
    const keptTo = (key: string, counted: (running: number) => boolean) =>
      Object.entries(rules.only)
        .filter(
          ([pattern, on]) =>
            on.includes(key) &&
            runs(key, pattern) &&
            counted(on.filter((other) => runs(other, pattern)).length),
        )
        .map(([pattern]) => pattern);
    const row = (
      account: RuleAccount,
      deviceId: string | null,
      computer: RuleComputer,
    ): AccountModelsRow | undefined => {
      if (account.providerId !== CLAUDE_PROVIDER_ID) return undefined;
      const key = accountKeyOn(deviceId, account.id);
      const models = rules.accounts[key];
      return {
        key,
        label: account.label,
        ...(account.login ? { login: account.login } : {}),
        ...(computer.where ? { where: computer.where } : {}),
        ...(models ? { models: [...models] } : {}),
        onlyHere: keptTo(key, (running) => running === 1),
        sharedHere: keptTo(key, (running) => running > 1),
        keptOut: this.deps
          .known(account.providerId)
          .filter((model) => !accountMayRun(applied, key, model).ok)
          .map((model) => model.id),
      };
    };
    const rows = [null, ...this.deps.devices()]
      .flatMap((deviceId) => {
        const computer = this.deps.at(deviceId);
        return (computer.accounts ?? []).map((account) => row(account, deviceId, computer));
      })
      .filter((entry): entry is AccountModelsRow => entry !== undefined);
    const seat = this.seatKeptBy(rules);
    return {
      on: this.deps.limits.on(),
      rules: { accounts: { ...rules.accounts }, only: { ...rules.only } },
      accounts: rows,
      ...(seat
        ? {
            seatKept: {
              account: this.labelOf(seat.accountId),
              model:
                this.deps.known(seat.model.provider).find((model) => model.id === seat.model.id)
                  ?.name ?? seat.model.id,
            },
          }
        : {}),
    };
  }
}
