import { type ModelRuleVerdict, patternId } from "@shared/fork_accountModels";
import * as m from "@shared/i18n/messages.generated";
import { claudeModelName } from "../claude/claudeModels";
import { parseAccountKey } from "../placed/accountKeys";
import { Flagship, type FlagshipOptions } from "./flagship";

type ModelRef = { provider: string; id: string };

/**
 * A model in a refusal a person reads, in Settings or on the first mate's
 * failure card: its catalog name, and a saved family (`claude-fable-*`) as
 * its words, "Claude Fable models". An id stays only for a model the
 * catalog does not name.
 */
function modelWords(id: string): string {
  if (!id.endsWith("*")) return claudeModelName(id) ?? id;
  const family = id
    .slice(0, -1)
    .split("-")
    .filter((word) => word !== "")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
  return m.settingsSeatModelFamily({ family });
}

/** What the seat reads of the rules the captain sets on accounts (`seatRules`). */
export type SeatRules = {
  /** Whether the account's Use when rule lets it serve the first mate now. */
  useWhen(accountId: string): boolean;
  /** Whether the account model rules let this computer's account run the model, and what keeps it. */
  verdict(accountId: string, model: ModelRef): ModelRuleVerdict;
  /** What the account's Use when rule holds it by for the first mate (docs/use-when.md, "Use anyway"). */
  hold?: FlagshipOptions["ruleHold"];
  /** The home's Use anyway: its offer and the pass the captain's click sets. */
  anyway?: FlagshipOptions["anyway"];
};

/**
 * The first mate's seat under the account model rules (fork;
 * docs/fork_account-models.md). The rules are hard limits, so the seat never
 * stands on an account they keep from the first mate's model: an account is
 * eligible only while it may run the model in question. That is the saved
 * model, except while another one is being picked (Settings, a move's
 * card): the seat is then asked about the picked model, before anything is
 * saved. An account runs its own provider's models alone, so a model of
 * another provider reads no rule of it, and neither does a question about a
 * provider as a whole (`servesFirstmate`), whose model is chosen afterwards.
 */
export class RuledFlagship extends Flagship {
  /** The model a read running now is for, or a whole provider; unset, the saved model. */
  private asked: ModelRef | "provider" | undefined;

  constructor(
    private readonly seat: FlagshipOptions,
    private readonly rules: SeatRules,
  ) {
    super({
      ...seat,
      rulesAllow: (accountId) => rules.useWhen(accountId),
      ...(rules.hold ? { ruleHold: rules.hold } : {}),
      ...(rules.anyway ? { anyway: rules.anyway } : {}),
    });
  }

  /**
   * Reads the seat for a model that is not the saved one yet, or for a
   * provider as a whole. The read answers without waiting, so a read for
   * one model never meets another's.
   */
  judging<T>(model: ModelRef | "provider", read: () => T): T {
    const before = this.asked;
    this.asked = model;
    try {
      return read();
    } finally {
      this.asked = before;
    }
  }

  /** The model the read running now is for: the picked one, else the saved one; none for a whole provider. */
  private inQuestion(): ModelRef | undefined {
    if (this.asked === "provider") return undefined;
    return this.asked ?? this.seat.settings.getFirstmateModel?.() ?? undefined;
  }

  private verdict(accountId: string, model: ModelRef | undefined): ModelRuleVerdict {
    if (!model || model.provider !== this.providerOf(accountId)) return { ok: true };
    return this.rules.verdict(accountId, model);
  }

  override isEligible(accountId: string): boolean {
    return super.isEligible(accountId) && this.verdict(accountId, this.inQuestion()).ok;
  }

  override servesFirstmate(providerId: string): boolean {
    return this.asked
      ? super.servesFirstmate(providerId)
      : this.judging("provider", () => super.servesFirstmate(providerId));
  }

  /**
   * An attach the rules alone leave no account for fails in words that name
   * the rule, in place of upstream's "is not connected": the account that
   * may run the first mate's model is paused, and another is signed in.
   */
  override async resolveBinding(
    modelProvider: string | undefined,
  ): ReturnType<Flagship["resolveBinding"]> {
    try {
      return await super.resolveBinding(modelProvider);
    } catch (failed) {
      const model = this.inQuestion();
      const refusal =
        model && model.provider === modelProvider ? this.refusalFor(model) : undefined;
      throw refusal ? new Error(refusal) : failed;
    }
  }

  /** An account the rules alone keep from the first mate's model says which rule, and what passes. */
  override ineligibilityReason(accountId: string): string | undefined {
    const model = this.inQuestion();
    const reason = this.judging("provider", () => super.ineligibilityReason(accountId));
    const verdict = reason ? { ok: true as const } : this.verdict(accountId, model);
    if (verdict.ok || !model) return reason;
    return m.settingsSeatAccountRuleRefused({
      rule: this.ruleWords(accountId, verdict),
      label: this.labelOf(accountId) ?? accountId,
      model: modelWords(model.id),
    });
  }

  /** The account a picked model's seat takes: `kept` while it may run the model, else the best that may. */
  accountFor(model: ModelRef, kept?: string): string | undefined {
    return this.judging(model, () =>
      kept && this.isEligible(kept) ? kept : this.deriveForProvider(model.provider),
    );
  }

  /**
   * Whether the rules alone leave a model no account to stand on: an
   * account the seat would take for another model of its provider is kept
   * from this one. False while no account would serve whatever the rules
   * said, which has its own words.
   */
  ruledOut(model: ModelRef): boolean {
    if (this.accountFor(model)) return false;
    return this.judging("provider", () => this.deriveForProvider(model.provider)) !== undefined;
  }

  /** Why a model the rules alone leave no account for is refused: each such account's rule, and what passes. */
  refusalFor(model: ModelRef): string | undefined {
    if (!this.ruledOut(model)) return undefined;
    const kept = this.judging("provider", () =>
      this.seat.vault.list(model.provider).filter((account) => this.isEligible(account.id)),
    ).flatMap((account) => {
      const verdict = this.verdict(account.id, model);
      return verdict.ok ? [] : [this.ruleWords(account.id, verdict)];
    });
    return m.settingsSeatModelRuleRefused({ model: modelWords(model.id), rules: kept.join("; ") });
  }

  private ruleWords(accountId: string, verdict: Exclude<ModelRuleVerdict, { ok: true }>): string {
    const label = this.labelOf(accountId) ?? accountId;
    if (verdict.by === "account") {
      return m.settingsSeatModelRuleList({
        label,
        models: verdict.models.map((saved) => modelWords(patternId(saved))).join(", "),
      });
    }
    // An account of this computer is named as Settings names it; one of another computer is not listed here.
    const others = verdict.on.flatMap((key) => {
      const named = parseAccountKey(key) ? undefined : this.labelOf(key);
      return named ? [named] : [];
    });
    const model = modelWords(patternId(verdict.model));
    return others.length === verdict.on.length
      ? m.settingsSeatModelRuleKept({ label, model, accounts: others.join(", ") })
      : m.settingsSeatModelRuleKeptElsewhere({ label, model });
  }
}

/** The first mate's seat: under the rules where the home has them (`seatRules`), else upstream's own. */
export function seatUnderRules(options: FlagshipOptions, rules: SeatRules | undefined): Flagship {
  return rules ? new RuledFlagship(options, rules) : new Flagship(options);
}

/** The account a model's seat takes, read for that model (`RuledFlagship.accountFor`). */
export function seatAccountFor(
  flagship: Flagship | undefined,
  model: ModelRef,
  kept?: string,
): string | undefined {
  if (flagship instanceof RuledFlagship) return flagship.accountFor(model, kept);
  return kept ?? flagship?.deriveForProvider(model.provider);
}

/**
 * The account a model picked in Settings takes. A pick the rules alone
 * leave no account for is refused before anything is saved, in words that
 * name the rule (`RuledFlagship.refusalFor`), never saved for the next
 * attach to fail on.
 */
export function pickedSeatAccount(
  flagship: Flagship | undefined,
  model: ModelRef,
): string | undefined {
  const accountId = seatAccountFor(flagship, model);
  const refused = accountId ? undefined : seatRefusal(flagship, model);
  if (refused) throw new Error(refused);
  return accountId;
}

/** Why the rules alone leave a model's seat no account (`RuledFlagship.refusalFor`). */
export function seatRefusal(flagship: Flagship | undefined, model: ModelRef): string | undefined {
  return flagship instanceof RuledFlagship ? flagship.refusalFor(model) : undefined;
}

/**
 * The account a move's card takes for its model (`seatAccountFor`). A model
 * the rules alone leave no account for is refused on the first mate's
 * failure card, in the same words as a pick in Settings, and answers null:
 * the move goes no further.
 */
export function movedSeatAccount(
  seat: { raiseTurnFailureCard(message: string): void },
  flagship: Flagship | undefined,
  model: ModelRef,
  kept?: string,
): string | undefined | null {
  const accountId = seatAccountFor(flagship, model, kept);
  const refused = accountId ? undefined : seatRefusal(flagship, model);
  if (!refused) return accountId;
  seat.raiseTurnFailureCard(refused);
  return null;
}

/** Whether a model the first mate could be put on is one the rules leave an account for. */
export function seatRuns(flagship: Flagship | undefined, model: ModelRef): boolean {
  return !(flagship instanceof RuledFlagship && flagship.ruledOut(model));
}
