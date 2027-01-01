import {
  type AccountModelRules,
  accountMayRun,
  type ModelRuleVerdict,
  patternNames,
  patternServes,
} from "@shared/fork_accountModels";
import type { ComputerSignIns } from "@shared/signIns";
import { accountOnKey, parseAccountKey } from "../placed/accountKeys";
import {
  accountModelVerdict,
  RuledAccountSelector,
  selectorUnderAccountModels,
  type TaskRuleCheck,
} from "../routing/fork_ruledAccountSelector";
import type { AccountSelectors } from "./accountChoice";
import {
  type AccountAskAnswer,
  type AccountAskDeps,
  type AccountAskInput,
  resolveAccountAsk,
} from "./fork_launchOn";

export { selectorUnderAccountModels };

/**
 * What a computer that runs work said of its sign-ins, as the account model
 * rules leave each account's list (`reportUnderRules`), for the pool a task
 * routes among there. A model the rules keep from every account there is
 * not offered, so neither a start placed there nor Automatic placement
 * chooses that computer for it.
 */
export function servedUnderAccountModels<S extends ComputerSignIns>(
  options: ReportSource,
  deviceId: string,
  signIns: S,
): S;
export function servedUnderAccountModels<S extends ComputerSignIns>(
  options: ReportSource,
  deviceId: string,
  signIns: S | null,
): S | null;
export function servedUnderAccountModels<S extends ComputerSignIns>(
  options: ReportSource,
  deviceId: string,
  signIns: S | null,
): S | null {
  const selector = options.selectors().over(deviceId, () => signIns);
  return selector instanceof RuledAccountSelector
    ? selector.report(signIns, options.catalog())
    : signIns;
}

type ModelRef = { provider: string; id: string };

type ReportSource = {
  selectors(): Pick<AccountSelectors, "over">;
  catalog(): readonly (ModelRef & { name: string })[];
};

/**
 * The crew's check of an account's rules for a task
 * (`AccountAttachment.rulesAllowTask`; fork, docs/fork_account-models.md):
 * its Use when rule lets it serve the task's work now, and the account model
 * rules let it run the model the task runs on, so a running conversation
 * whose account a rule now keeps from its model lets go at its next turn as
 * one Use when skips does. The account model rules' own verdicts ride on it
 * for a move the captain asks for and a start, which pass Use when and never
 * these.
 */
export function taskRuleCheck(selectors: Pick<AccountSelectors, "at">): TaskRuleCheck {
  const there = (accountKey: string) => {
    const on = parseAccountKey(accountKey);
    return {
      selector: selectors.at(on?.deviceId ?? null),
      accountId: on?.accountId ?? accountKey,
    };
  };
  const ofTask = (accountKey: string, taskId: string): ModelRuleVerdict => {
    const { selector, accountId } = there(accountKey);
    return selector instanceof RuledAccountSelector
      ? selector.taskVerdict(accountId, taskId)
      : { ok: true };
  };
  return Object.assign(
    (accountKey: string, taskId: string) => {
      const { selector, accountId } = there(accountKey);
      return selector.ruleAllows(accountId, taskId) && ofTask(accountKey, taskId).ok;
    },
    {
      ofTask,
      ofModel: (accountKey: string, model: ModelRef) => {
        const on = accountOnKey(accountKey);
        return accountModelVerdict(selectors.at(on.deviceId), on.accountId, model);
      },
      couldKeep: (deviceId: string | null, model: ModelRef) => {
        const selector = selectors.at(deviceId);
        return (
          selector instanceof RuledAccountSelector &&
          rulesCouldKeep(selector.rules(), deviceId, model)
        );
      },
    },
  );
}

/**
 * Whether the rules could keep an account of that computer (null, the home)
 * from the model: the model is kept to named accounts, or the list of an
 * account there of the model's provider leaves it out. A list that names
 * another provider's models is an account no start on this model binds. A
 * start that names no account leaves the choice to the computer it runs on,
 * which reads no rule of the home's, so it asks this first.
 */
export function rulesCouldKeep(
  rules: AccountModelRules,
  deviceId: string | null,
  model: ModelRef,
): boolean {
  if (Object.keys(rules.only).some((pattern) => patternNames(pattern, model))) return true;
  return Object.entries(rules.accounts).some(
    ([key, list]) =>
      accountOnKey(key).deviceId === deviceId &&
      list.some((pattern) => patternServes(pattern, model)) &&
      !accountMayRun(rules, key, model).ok,
  );
}

/**
 * The account the captain named for a task, as every computer's selectors
 * answer it (`AccountAttachment.resolveAsk`, `resolveAccountAsk`): the facts,
 * rules and lists a pick there reads, and the account model rules, which no
 * admin force passes.
 */
export function accountAsks(
  selectors: Pick<AccountSelectors, "facts" | "at" | "listed" | "now">,
  withheld: AccountAskDeps["withheld"],
): (input: AccountAskInput) => AccountAskAnswer {
  const deps: AccountAskDeps = {
    facts: (deviceId) => selectors.facts(deviceId),
    at: (deviceId) => selectors.at(deviceId),
    listed: (account) => selectors.listed(account),
    withheld,
    now: () => selectors.now(),
    modelRule: (key, model) => {
      const on = accountOnKey(key);
      return accountModelVerdict(selectors.at(on.deviceId), on.accountId, model);
    },
  };
  return (input) => resolveAccountAsk(deps, input);
}
