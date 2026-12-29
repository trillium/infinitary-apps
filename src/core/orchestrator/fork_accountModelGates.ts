import { accountMayRun, patternId } from "@shared/fork_accountModels";
import { englishOf, saidPart } from "@shared/i18n/said";
import { type PlacementWait, placementUseWhenWait, USE_WHEN_SPENT_WAIT } from "@shared/placement";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { ComputerSignIns } from "@shared/signIns";
import type { WebSearchChoice } from "@shared/webSearch";
import type { AccountSelectors } from "../computers/accountChoice";
import { ASKED_ACCOUNT_NOT_SERVING, askAllows, startsOnAsked } from "../computers/fork_accountAsk";
import { servedUnderAccountModels } from "../computers/fork_accountChoice";
import { ASKED_MODEL_NOT_SERVING, runsOnAskedModel } from "../computers/fork_laneAsk";
import { accountKeyOn, parseAccountKey } from "../placed/accountKeys";
import type { AccountSelector } from "../routing/accountRouter";
import { accountModelLimits } from "../routing/fork_accountModelLimits";
import { unnamedModel } from "../routing/fork_pickedModel";
import type { AccountModelHold, TaskRuleCheck } from "../routing/fork_ruledAccountSelector";
import type { SettingsStore } from "../storage/settingsStore";
import type { SeatRules } from "./fork_ruledFlagship";

type ModelRef = { provider: string; id: string };
type Asked = Parameters<typeof startsOnAsked>[0] & Parameters<typeof runsOnAskedModel>[0];

/**
 * Where the crew meets the limits the fork lets the captain set on a task
 * or an account, beside the account pick that already obeys them: a waiting
 * reopen's words, a move between accounts, a start, and the first mate's own
 * seat. Each of upstream's files calls one function here.
 */

/** The wait of a task the account model rules hold: no account that may run its model serves now. */
export function accountModelsWait(model: string): PlacementWait {
  const fact = saidPart("placeModelRuleWait", { model });
  return { kind: "model", words: englishOf(fact), said: fact };
}

/** The wait a reopen says for what its account's rules hold: Use when's, or the account model rules'. */
export function ruleHoldWait(held: AccountModelHold, now: number): PlacementWait {
  if (held.accountModels !== undefined) return accountModelsWait(held.accountModels);
  return held.spent ? USE_WHEN_SPENT_WAIT : placementUseWhenWait(held.until, now);
}

/**
 * Why a task may not move onto `accountKey`, whoever asks, as the message
 * that says so: it was asked onto another account
 * (docs/helper/fork_task-own-account.md), or the account model rules keep
 * that account from the model the task runs on (docs/fork_account-models.md).
 */
export function switchLimit(
  accounts: { rulesAllowTask?: TaskRuleCheck } | undefined,
  record: { id: string; shape?: { account_ask?: string } | null },
  accountKey: string,
): "crewmateSwitchAskedAccount" | "crewmateSwitchModelRule" | undefined {
  if (!askAllows(record.shape?.account_ask, accountKey)) return "crewmateSwitchAskedAccount";
  return accounts?.rulesAllowTask?.ofTask?.(accountKey, record.id).ok === false
    ? "crewmateSwitchModelRule"
    : undefined;
}

/**
 * Why a start opens nothing, in the words its failure says: the task was
 * asked onto one account or one model and would start on another
 * (docs/helper/fork_task-own-account.md, docs/helper/fork_usage-lanes.md), or
 * the account model rules keep its account from its model
 * (docs/fork_account-models.md). The account is one of the computer the task
 * runs on, as its record names that computer. A start that names no account
 * leaves the choice to that computer, which reads no rule of the home's, so
 * it is refused while a rule could keep one of its accounts from the model.
 */
export function startLimit(
  options: {
    accounts?: { rulesAllowTask?: TaskRuleCheck } | undefined;
    tasks: { get(taskId: string): Asked };
  },
  taskId: string,
  accountId: string | undefined,
  model: ModelRef | undefined,
): string | undefined {
  const record = options.tasks.get(taskId);
  const runsOn = record?.deviceId ?? null;
  if (!startsOnAsked(record, accountId)) return ASKED_ACCOUNT_NOT_SERVING;
  if (!runsOnAskedModel(record, model)) return ASKED_MODEL_NOT_SERVING;
  const rules = options.accounts?.rulesAllowTask;
  if (!model || !rules) return undefined;
  if (accountId === undefined) {
    // i18n-exempt: a start's failure, read by the first mate's model, in English
    return rules.couldKeep?.(runsOn, model)
      ? `This task did not start: the account model rules keep ${model.id} from some accounts, and no account that may run it serves where the task runs now, so none was bound. It starts once an allowed account there serves ${model.id}, or once the rule changes (app_change allowed-models or model-only-on).`
      : undefined;
  }
  const key = parseAccountKey(accountId) ? accountId : accountKeyOn(runsOn, accountId);
  const verdict = rules.ofModel?.(key, model);
  if (!verdict || verdict.ok) return undefined;
  // i18n-exempt: a start's failure, read by the first mate's model, in English
  return verdict.by === "account"
    ? `This task did not start: the account chosen for it may run only ${verdict.models.map(patternId).join(", ")} by its models rule, and the task runs on ${model.id}. It starts on an account that may run ${model.id}, or once the rule changes (app_change allowed-models).`
    : `This task did not start: ${patternId(verdict.model)} is kept to other accounts by its rule, so the account chosen for it may not run ${model.id}. It starts on an account the rule names, or once the rule changes (app_change model-only-on).`;
}

/**
 * What the first mate's seat reads of the rules (`RuledFlagship`): whether
 * an account's Use when rule lets it serve the first mate now, for a move
 * the seat makes by itself, and the account model rules' verdict on an
 * account of this computer running a model; and for Use anyway, what the Use
 * when rule holds an account by, and the home's pass.
 */
export function seatRules(
  accounts: Pick<AccountSelector, "ruleVerdict"> & Partial<Pick<AccountSelector, "ruleHoldOf">>,
  settings: Pick<SettingsStore, "prefixed">,
  anyway?: SeatRules["anyway"],
): SeatRules {
  const limits = accountModelLimits(settings);
  return {
    useWhen: (accountId) => accounts.ruleVerdict(accountId, { kind: "firstmate" }).ok,
    verdict: (accountId, model) => accountMayRun(limits.rules(), accountId, model),
    hold: (accountId) => accounts.ruleHoldOf?.(accountId, "firstmate"),
    ...(anyway ? { anyway } : {}),
  };
}

/**
 * What a computer that runs work is answered before a search there
 * (`HomeWebSearch.answer`), under the account model rules. That computer
 * binds the Claude row's account by itself and reads no rule of the home's,
 * so the row is answered off while a rule could keep one of its accounts
 * from the model the row searches with. A Claude crewmate's own row searches
 * on its own account and model, which its turns already obey.
 */
export async function searchChoiceThere<
  A extends { choice: WebSearchChoice; models: { claude?: ModelRef } },
>(
  accounts: { rulesAllowTask?: TaskRuleCheck } | undefined,
  crewmate: { machineId: string; model?: ModelRef | undefined },
  answer: Promise<A>,
): Promise<A> {
  const answered = await answer;
  const couldKeep = accounts?.rulesAllowTask?.couldKeep;
  if (!couldKeep || crewmate.model?.provider === CLAUDE_PROVIDER_ID) return answered;
  const model = answered.models.claude ?? unnamedModel(CLAUDE_PROVIDER_ID);
  return couldKeep(crewmate.machineId, model)
    ? { ...answered, choice: { ...answered.choice, claude: false } }
    : answered;
}

/**
 * What a computer that runs work says of its sign-ins, for the pool a task
 * there routes among (`PlacedAccountsOptions.signIns`), with each account's
 * list as the account model rules leave it (`servedUnderAccountModels`).
 */
export function signInsUnderAccountModels(
  signIns: { signInsOf(deviceId: string): Promise<ComputerSignIns | null> },
  selectors: () => Pick<AccountSelectors, "over">,
  catalog: () => readonly (ModelRef & { name: string })[],
): (deviceId: string) => Promise<ComputerSignIns | null> {
  return async (deviceId) =>
    servedUnderAccountModels({ selectors, catalog }, deviceId, await signIns.signInsOf(deviceId));
}
