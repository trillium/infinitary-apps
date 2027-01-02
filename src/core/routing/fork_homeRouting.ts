import { parseOfferingKey } from "@shared/modelSlots";
import type { AccountSelectorsOptions } from "../computers/accountChoice";
import type { AccountFacts } from "../computers/accountFacts";
import { accountAskReader, accountForceReader } from "../computers/fork_accountAsk";
import { modelAskReader } from "../computers/fork_laneAsk";
import type { AccountVault } from "../pi/accountVault";
import type { SettingsStore } from "../storage/settingsStore";
import { accountModelLimits } from "./fork_accountModelLimits";

type ModelRef = { provider: string; id: string };

/**
 * What the fork adds to the home's routing (`startHomeRouting`), in one
 * place: the readers every computer's account selector takes (a task's asked
 * account, its admin force, its own model, a paused account's list and the
 * account model rules), and the pool routing ranks as the account model
 * rules leave it (docs/fork_account-models.md).
 */
export function forkRouting(
  options: {
    settings: Pick<SettingsStore, "prefixed">;
    tasks: { get(taskId: string): unknown };
    vault: Pick<AccountVault, "listedModels">;
  },
  /** The model routing last served a task (`Router.servedChoice`). */
  served: (taskId: string) => ModelRef | undefined,
): {
  selectors: Pick<
    AccountSelectorsOptions,
    "accountAsk" | "accountForce" | "listedModels" | "allowanceOnly" | "accountModelRules"
  >;
  /** The pool routing ranks, from the whole pool and this computer's own account facts. */
  pool(
    available: () => ModelRef[],
    facts: () => Pick<AccountFacts, "served"> | null,
  ): () => ModelRef[];
  /** Whether the account model rules let the account key run the model. */
  mayRun(accountKey: string, model: ModelRef): boolean;
} {
  const { settings, tasks, vault } = options;
  const limits = accountModelLimits(settings);
  const lane = modelAskReader(tasks);
  return {
    selectors: {
      accountAsk: accountAskReader(tasks),
      accountForce: accountForceReader(tasks),
      listedModels: (account) => vault.listedModels(account),
      allowanceOnly: (taskId) => lane(taskId) !== undefined,
      accountModelRules: {
        rules: () => limits.rules(),
        key: () => limits.key(),
        // The model the conversation runs on, as its record names it; before one, the routed one.
        taskModel: (taskId) => {
          const named = (tasks.get(taskId) as { model?: string | null } | undefined)?.model;
          return named ? parseOfferingKey(named) : served(taskId);
        },
      },
    },
    pool: (available, facts) => () => limits.pool(facts()?.served ?? [], available()),
    mayRun: (accountKey, model) => limits.allows(accountKey, model),
  };
}
