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
} from "@shared/fork_accountModels";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { accountKeyOn } from "../placed/accountKeys";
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

/** A refusal's words: served to the first mate or a connected program, in English. */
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

  /** Refuses rules that would forbid the account and model the first mate answers on now. */
  private keepSeat(next: AccountModelRules): void {
    const seat = this.deps.seat();
    if (!seat || accountMayRun(next, seat.accountId, seat.model).ok) return;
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
    if (request.models === null && accounts[kept] !== undefined) {
      delete accounts[kept];
      this.deps.limits.save({ ...saved, accounts });
      const view = this.view();
      const row = view.accounts.find((each) => each.key === kept);
      return {
        view,
        named: row ? `${row.label}${row.where ? ` ${row.where}` : ""}` : kept,
        // i18n-exempt: an Activity line, fork-only words
        now: "every model it serves",
      };
    }
    const computer = this.deps.at(deviceId);
    const account = this.account(request.account, computer);
    const key = accountKeyOn(deviceId, account.id);
    if (request.models === null) delete accounts[key];
    else
      accounts[key] = [
        ...new Set(request.models.map((model) => this.model(model, account.providerId))),
      ];
    const next = { ...saved, accounts };
    if (this.deps.limits.on()) this.keepSeat(next);
    this.deps.limits.save(next);
    return {
      view: this.view(),
      named: `${account.label}${this.suffix(computer)}`,
      // i18n-exempt: an Activity line, fork-only words
      now: accounts[key]
        ? `only ${accounts[key].map(patternId).join(", ")}`
        : "every model it serves",
    };
  }

  setOnly(request: ModelOnlyOnRequest): AccountModelRulesSaved {
    const saved = this.deps.limits.saved();
    const only = { ...saved.only };
    if (request.accounts === null) {
      const pattern =
        only[request.model] !== undefined
          ? request.model
          : this.model(request.model, CLAUDE_PROVIDER_ID);
      delete only[pattern];
      this.deps.limits.save({ ...saved, only });
      // i18n-exempt: an Activity line, fork-only words
      return { view: this.view(), named: patternId(pattern), now: "any account" };
    }
    const pattern = this.model(request.model, CLAUDE_PROVIDER_ID);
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
        onlyHere: Object.entries(rules.only)
          .filter(([, on]) => on.includes(key))
          .map(([pattern]) => pattern),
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
    return {
      on: this.deps.limits.on(),
      rules: { accounts: { ...rules.accounts }, only: { ...rules.only } },
      accounts: rows,
    };
  }
}
