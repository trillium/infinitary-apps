import { AsyncLocalStorage } from "node:async_hooks";
import {
  type AccountModelRules,
  accountIsLimited,
  accountMayRun,
  type ModelRuleVerdict,
  modelRuleReason,
} from "@shared/fork_accountModels";
import type { ComputerSignIns } from "@shared/signIns";
import { accountKeyOn } from "../placed/accountKeys";
import { AccountSelector, type AccountSelectorOptions, type RuleHold } from "./accountRouter";
import { modelBeingPicked, pickedModel } from "./fork_pickedModel";
import type { PlacedWorkData } from "./placedWork";

type ModelRef = { provider: string; id: string };

// A pick that names no model waits (its placed work, the Recommendation tool)
// before it reads Use on, so the model it is read for rides that pick's own
// asynchronous context and no other pick's.
const unnamedPick = new AsyncLocalStorage<ModelRef>();

/**
 * What a selector reads of the account model rules (fork;
 * docs/fork_account-models.md): the rules that apply now, and the model a
 * task's conversation runs on where the home's record names one.
 */
export type AccountModelRuleSource = {
  rules(): AccountModelRules;
  /** The rules as one comparable string, so a waiting task tries again once one changes. */
  key(): string;
  taskModel?(taskId: string): ModelRef | undefined;
};

/** A rule's hold, or the account model rules': the model they keep from every account with room. */
export type AccountModelHold = RuleHold & { accountModels?: string };

/**
 * The crew's check of an account's rules for a task
 * (`AccountAttachment.rulesAllowTask`), which carries the account model
 * rules' own verdict beside it: a move the captain asks for passes Use when
 * and never these, so it reads this alone.
 */
export type TaskRuleCheck = ((accountKey: string, taskId: string) => boolean) & {
  /** Why the rules keep the account from the model the task runs on. */
  ofTask?(accountKey: string, taskId: string): ModelRuleVerdict;
  /** Why the rules keep the account from a model. */
  ofModel?(accountKey: string, model: ModelRef): ModelRuleVerdict;
  /** Whether the rules could keep an account of that computer (null, the home) from the model (`rulesCouldKeep`). */
  couldKeep?(deviceId: string | null, model: ModelRef): boolean;
};

// A list no real model is in: an account whose every listed model the rules
// keep from it must not read as one that has not said what it serves, which
// stands in for any model.
const NO_MODEL: ModelRef = Object.freeze({ provider: "fork-account-models", id: "none" });

type Shared = {
  /** The model a pick is being read for: an account the rules keep from it reads as left out. */
  reading?: ModelRef;
  /** The reasons the next recorded pick adds: the accounts the rules passed over. */
  noting?: string[];
};

function listUnderRules(
  rules: AccountModelRules,
  accountKey: string,
  models: readonly ModelRef[],
): ModelRef[] {
  if (models.length === 0 || !accountIsLimited(rules, accountKey)) return [...models];
  const left = models.filter((model) => accountMayRun(rules, accountKey, model).ok);
  return left.length > 0 ? left : [NO_MODEL];
}

/**
 * What a computer that runs work said of its sign-ins, with each account's
 * list as the rules leave it, for the pool a task there routes among. An
 * account that lists nothing takes `catalog` for its provider first, as that
 * pool would give it (`catalogWhereUnlisted`), and one the rules leave no
 * model loses its row, since an empty row reads as an account that has not
 * said what it serves.
 */
export function reportUnderRules<S extends Pick<ComputerSignIns, "served" | "accounts">>(
  rules: AccountModelRules,
  deviceId: string | null,
  signIns: S | null,
  catalog: readonly (ModelRef & { name: string })[],
): S | null {
  if (!signIns?.served) return signIns;
  const limited = (accountId: string) => accountIsLimited(rules, accountKeyOn(deviceId, accountId));
  if (!signIns.served.some((row) => limited(row.accountId))) return signIns;
  return {
    ...signIns,
    served: signIns.served.flatMap((row) => {
      if (!limited(row.accountId)) return [row];
      const key = accountKeyOn(deviceId, row.accountId);
      const providerId = signIns.accounts.find((one) => one.id === row.accountId)?.providerId;
      const listed =
        row.models.length > 0
          ? row.models
          : catalog.filter((model) => model.provider === providerId);
      const models = listed.filter((model) => accountMayRun(rules, key, model).ok);
      if (models.length === listed.length) return [row];
      return models.length > 0 ? [{ ...row, models }] : [];
    }),
  };
}

function optionsUnderRules(
  source: AccountModelRuleSource,
  deviceId: string | null,
  given: AccountSelectorOptions,
  shared: Shared,
): AccountSelectorOptions {
  const { accountModels, listedModels, decisions } = given;
  return {
    ...given,
    ...(accountModels
      ? {
          accountModels: () =>
            accountModels()?.map((row) => ({
              ...row,
              models: listUnderRules(
                source.rules(),
                accountKeyOn(deviceId, row.accountId),
                row.models,
              ),
            })),
        }
      : {}),
    ...(listedModels
      ? {
          listedModels: (account) =>
            listUnderRules(source.rules(), accountKeyOn(deviceId, account.id), [
              ...listedModels(account),
            ]),
        }
      : {}),
    // The record of a pick names each account the rules passed over, as it names one Use on left out.
    decisions: Object.create(decisions, {
      recordAccount: {
        value: (input: Parameters<typeof decisions.recordAccount>[0]) =>
          decisions.recordAccount({
            ...input,
            reasons: [...(shared.noting ?? []), ...input.reasons],
          }),
      },
    }),
  };
}

/**
 * The account selector under the account model rules (fork;
 * docs/fork_account-models.md). The rules are hard limits, so they are read
 * here, in the one place every pick, resume, move and offer on every computer
 * asks: an account lists only the models its rules let it run, and a pick for
 * a model passes over every account the rules keep from it, whatever asked
 * for that account - a preference, a named account or an admin force.
 */
export class RuledAccountSelector extends AccountSelector {
  private constructor(
    private readonly source: AccountModelRuleSource,
    private readonly deviceId: string | null,
    private readonly given: AccountSelectorOptions,
    private readonly shared: Shared,
  ) {
    super(optionsUnderRules(source, deviceId, given, shared));
  }

  static over(
    source: AccountModelRuleSource,
    deviceId: string | null,
    given: AccountSelectorOptions,
  ): RuledAccountSelector {
    return new RuledAccountSelector(source, deviceId, given, {});
  }

  /** The rules that apply now. */
  rules(): AccountModelRules {
    return this.source.rules();
  }

  /** What this selector's computer said of its sign-ins, as the rules leave each account's list (`reportUnderRules`). */
  report<S extends Pick<ComputerSignIns, "served" | "accounts">>(
    signIns: S | null,
    catalog: readonly (ModelRef & { name: string })[],
  ): S | null {
    return reportUnderRules(this.source.rules(), this.deviceId, signIns, catalog);
  }

  /** Why the rules keep the account from the model, by its id on this selector's computer. */
  modelVerdict(accountId: string, model: ModelRef): ModelRuleVerdict {
    return accountMayRun(this.source.rules(), accountKeyOn(this.deviceId, accountId), model);
  }

  /** The same for the model the task runs on: its conversation's, else its newest routed one. */
  taskVerdict(accountId: string, taskId: string): ModelRuleVerdict {
    const model = this.modelOf(taskId);
    return model ? this.modelVerdict(accountId, model) : { ok: true };
  }

  private mayRun(accountId: string, model: ModelRef): boolean {
    return this.modelVerdict(accountId, model).ok;
  }

  private modelOf(taskId: string | undefined): ModelRef | undefined {
    if (!taskId) return undefined;
    const running = this.source.taskModel?.(taskId);
    if (running?.provider) return running;
    const routed = this.given.decisions.latestRouting(taskId);
    return routed?.provider && routed.model
      ? { provider: routed.provider, id: routed.model }
      : undefined;
  }

  /** The provider's accounts the rules keep from the model. */
  private kept(model: ModelRef): { id: string; label: string; enabled: boolean }[] {
    return this.given.pool
      .list(model.provider)
      .filter((account) => !this.mayRun(account.id, model));
  }

  // The base rule's reads are synchronous, so the model one is read for cannot leak into another.
  private reads<T>(model: ModelRef | undefined, read: () => T): T {
    const before = this.shared.reading;
    this.shared.reading = model;
    try {
      return read();
    } finally {
      this.shared.reading = before;
    }
  }

  /**
   * While a pick is read for a model, an account the rules keep from it
   * reads as one whose Use on leaves the work out: it neither serves the
   * model nor stands in for an account that lists it, and a model whose
   * allowed accounts are all spent is ranked by the allowed one with the
   * most room, so it reads as spent and the task waits (`crewAccount`).
   */
  override allows(accountId: string, project: string | null): boolean {
    const model = this.shared.reading ?? unnamedPick.getStore();
    return super.allows(accountId, project) && (!model || this.mayRun(accountId, model));
  }

  /**
   * A crewmate's pick names its model. A pick that names none (a decision
   * question, a program's question, a web search) is read for
   * the model its caller says it is for (`pickingFor`), or for a model no
   * rule names, so an account kept to a list never takes work whose model
   * nobody said. Its ranking stays its own: the accounts the rules keep from
   * the model read as left out, as Use on leaves an account out.
   */
  override async pickForSpawn(
    taskId: string,
    piProviderId: string,
    crew?: { model: string; passing?: readonly string[] },
  ): Promise<{ accountId?: string; record(): void; selected(): void }> {
    const model = crew ? { provider: piProviderId, id: crew.model } : pickedModel(piProviderId);
    const kept = this.kept(model);
    if (kept.length === 0) return super.pickForSpawn(taskId, piProviderId, crew);
    const pick = crew
      ? await super.pickForSpawn(taskId, piProviderId, {
          ...crew,
          passing: [...(crew.passing ?? []), ...kept.map((account) => account.id)],
        })
      : await unnamedPick.run(model, () => super.pickForSpawn(taskId, piProviderId));
    // A forced account brings no Use on to a pick, so the rules are read of the account it took.
    if (pick.accountId && !this.mayRun(pick.accountId, model))
      return { record: () => {}, selected: () => {} };
    const reasons = kept.flatMap((account) => {
      const verdict = this.modelVerdict(account.id, model);
      // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
      return verdict.ok || !account.enabled
        ? []
        : [`skipped ${account.label}: ${modelRuleReason(verdict)}`];
    });
    return {
      ...pick,
      record: () => {
        this.shared.noting = reasons;
        try {
          pick.record();
        } finally {
          this.shared.noting = undefined;
        }
      },
    };
  }

  /**
   * A resume never keeps an account the rules keep from the model it
   * resumes on, or from the task's own model when it names none: it binds
   * an allowed sibling as a resume with no account left does, or waits.
   */
  override async reselectForResume(
    taskId: string,
    accountId: string | null,
    model?: ModelRef,
  ): ReturnType<AccountSelector["reselectForResume"]> {
    const on = model ?? this.modelOf(taskId);
    if (!accountId || !on || this.mayRun(accountId, on))
      return super.reselectForResume(taskId, accountId, model);
    const next = await super.reselectForResume(taskId, null, on);
    if (next.accountId) return { ...next, changed: true };
    const held = next.held ?? this.ruleHold(taskId, on);
    return { ...next, changed: true, leftOut: true, ...(held ? { held } : {}) };
  }

  override crewAccount(
    piProviderId: string,
    model: string | undefined,
    evaluation?: PlacedWorkData,
    taskId?: string,
    passing?: readonly string[],
  ): string | undefined {
    const on = model === undefined ? undefined : { provider: piProviderId, id: model };
    const kept = on ? this.kept(on).map((account) => account.id) : [];
    if (kept.length === 0)
      return super.crewAccount(piProviderId, model, evaluation, taskId, passing);
    return this.reads(on, () =>
      super.crewAccount(piProviderId, model, evaluation, taskId, [...(passing ?? []), ...kept]),
    );
  }

  override runOutTarget(
    piProviderId: string,
    fromAccountId: string,
    model: string | undefined,
    project: string | null,
    taskId?: string,
  ): string | undefined {
    const on = model === undefined ? this.modelOf(taskId) : { provider: piProviderId, id: model };
    return this.reads(on?.provider === piProviderId ? on : undefined, () =>
      super.runOutTarget(piProviderId, fromAccountId, model, project, taskId),
    );
  }

  /** Use anyway sets a Use when rule aside, never a model rule: an account one keeps from the model is no offer. */
  override ruleHeldWithRoom(
    taskId: string | undefined,
    provider: string,
    model: string | undefined,
  ): ReturnType<AccountSelector["ruleHeldWithRoom"]> {
    return this.reads(model === undefined ? undefined : { provider, id: model }, () =>
      super.ruleHeldWithRoom(taskId, provider, model),
    );
  }

  override offersModel(accountId: string, model: ModelRef): boolean {
    return this.mayRun(accountId, model) && super.offersModel(accountId, model);
  }

  override servesNow(
    accountId: string,
    model: ModelRef,
    project: string | null,
    taskId?: string,
  ): boolean {
    return this.mayRun(accountId, model) && super.servesNow(accountId, model, project, taskId);
  }

  /**
   * Beside what Use when holds: the rules keep the model from an account
   * that would serve the task, and no account that may run it serves it now.
   */
  override ruleHold(
    taskId: string | undefined,
    model?: { provider: string; id?: string | undefined },
  ): AccountModelHold | undefined {
    const held = super.ruleHold(taskId, model);
    if (held) return held;
    const on = model?.id ? { provider: model.provider, id: model.id } : this.modelOf(taskId);
    if (!on) return undefined;
    const project = this.projectOf(taskId);
    const accounts = this.given.pool.list(on.provider);
    const keeps = accounts.some(
      (account) =>
        !this.mayRun(account.id, on) &&
        this.serving(account.id, taskId) &&
        super.allows(account.id, project),
    );
    if (!keeps) return undefined;
    return accounts.some((account) => this.servesNow(account.id, on, project, taskId))
      ? undefined
      : { accountModels: on.id };
  }

  override servingState(): string {
    return JSON.stringify([super.servingState(), this.source.key()]);
  }
}

/** The selector for one computer's accounts: under the account model rules where the home keeps them. */
export function selectorUnderAccountModels(
  source: AccountModelRuleSource | undefined,
  deviceId: string | null,
  options: AccountSelectorOptions,
): AccountSelector {
  return source
    ? RuledAccountSelector.over(source, deviceId, options)
    : new AccountSelector(options);
}

/** Why the account model rules keep an account of that selector from a model; a selector under none keeps nothing. */
export function accountModelVerdict(
  selector: AccountSelector,
  accountId: string,
  model: ModelRef,
): ModelRuleVerdict {
  return selector instanceof RuledAccountSelector
    ? selector.modelVerdict(accountId, model)
    : { ok: true };
}

/**
 * A provider's accounts as a search row looks its caller's own account up
 * among them (`HomeWebSearchOptions.accounts`): inside a row's bind, only
 * those the rules let run the model the row searches with, so a crewmate's
 * own account takes no search on a model the rules keep from it and the
 * policy's pick answers in its place.
 */
export function accountsForSearch<A extends { id: string }>(
  selector: AccountSelector,
  accounts: A[],
): A[] {
  const model = modelBeingPicked();
  if (!model) return accounts;
  return accounts.filter((account) => accountModelVerdict(selector, account.id, model).ok);
}
