import {
  type AccountModelRules,
  accountIsLimited,
  accountMayRun,
  accountModelRulesSchema,
  NO_ACCOUNT_MODEL_RULES,
  rulesKey,
} from "@shared/fork_accountModels";
import type { SettingsStore } from "../storage/settingsStore";

/**
 * The one owner of the account model rules (fork; docs/fork_account-models.md):
 * the saved rules, their switch, and the one reading of them every pick,
 * pool, launch and move shares. The rules are hard limits, so nothing here
 * takes a task, a preference or an admin force: an account either may run a
 * model or it may not.
 *
 * Every computer's account selector reads them (`RuledAccountSelector`), so
 * no pick, resume or move binds an account to a model they keep from it; the
 * pools routing ranks are narrowed too (`pool` here, `reportUnderRules` for a
 * computer that runs work), so a model no account may run is not chosen in
 * the first place.
 */

type Rows = ReturnType<SettingsStore["prefixed"]>;
type ModelRef = { provider: string; id: string };

const ROWS = "fork-account-models:";
const RULES = "rules";
const SWITCH = "on";

export class AccountModelLimits {
  // This class is the rows' one writer, so what it last read or wrote is what is saved.
  private read: { on: boolean; saved: AccountModelRules; key: string } | undefined;

  constructor(private readonly rows: Rows) {}

  private state() {
    if (!this.read) {
      const parsed = accountModelRulesSchema.safeParse(this.rows.get(RULES));
      const saved = parsed.success ? parsed.data : NO_ACCOUNT_MODEL_RULES;
      const on = this.rows.get(SWITCH) !== false;
      this.read = { on, saved, key: on ? rulesKey(saved) : "off" };
    }
    return this.read;
  }

  /** Whether the rules apply: on in every home until switched off. */
  on(): boolean {
    return this.state().on;
  }

  setOn(on: boolean): void {
    this.rows.set(SWITCH, on);
    this.read = undefined;
  }

  /** The rules as saved, whatever the switch says. */
  saved(): AccountModelRules {
    return this.state().saved;
  }

  save(rules: AccountModelRules): void {
    this.rows.set(RULES, accountModelRulesSchema.parse(rules));
    this.read = undefined;
  }

  /** The rules every reader applies: none while the switch is off. */
  rules(): AccountModelRules {
    const state = this.state();
    return state.on ? state.saved : NO_ACCOUNT_MODEL_RULES;
  }

  /** What a pick's state reads of the rules, so a waiting task tries again once one changes. */
  key(): string {
    return this.state().key;
  }

  /** Whether the account `accountKey` names (`accountKeyOn`) may run the model. */
  allows(accountKey: string, model: ModelRef): boolean {
    return accountMayRun(this.rules(), accountKey, model).ok;
  }

  /**
   * This computer's routing pool as the rules leave it: a model stays while an
   * account that lists it may run it, or while no account lists it (a custom
   * provider's own). Routing then never chooses a model only to find that no
   * account may run it.
   */
  pool<M extends ModelRef>(
    lists: readonly { accountId: string; models: readonly ModelRef[] }[],
    models: readonly M[],
  ): M[] {
    const rules = this.rules();
    if (!lists.some((row) => accountIsLimited(rules, row.accountId))) return [...models];
    const same = (a: ModelRef, b: ModelRef) => a.provider === b.provider && a.id === b.id;
    return models.filter((model) => {
      const listing = lists.filter((row) => row.models.some((listed) => same(listed, model)));
      return (
        listing.length === 0 || listing.some((row) => accountMayRun(rules, row.accountId, model).ok)
      );
    });
  }
}

const owners = new WeakMap<object, AccountModelLimits>();

/** The rules' owner for a home's settings: one for each settings store, made at its first reader. */
export function accountModelLimits(settings: Pick<SettingsStore, "prefixed">): AccountModelLimits {
  let owner = owners.get(settings);
  if (!owner) {
    owner = new AccountModelLimits(settings.prefixed(ROWS));
    owners.set(settings, owner);
  }
  return owner;
}
