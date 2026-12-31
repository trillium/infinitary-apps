import {
  AccountSelectors,
  SelectionMarks,
  selectorsAttachment,
} from "@core/computers/accountChoice";
import { accountAskReader, accountForceReader } from "@core/computers/fork_accountAsk";
import type { AccountAttachment } from "@core/orchestrator/crewSupervisorOptions";
import type { CrewMachines } from "@core/placed/crewMachines";
import type { UseWhenSource } from "@core/routing/accountRouter";
import { AccountModelLimits } from "@core/routing/fork_accountModelLimits";
import type { AccountDecisionInput } from "@core/storage/decisionStore";
import type { AccountView } from "@shared/accounts";
import type { AccountUseWhen } from "@shared/accountUseWhen";
import type { AccountModelRules } from "@shared/fork_accountModels";
import { parseOfferingKey } from "@shared/modelSlots";
import type { QuotaWindowView } from "@shared/quota";
import type { ComputerSignIns } from "@shared/signIns";

/**
 * The accounts and computers a launch test names (fork; "launch X task on Y
 * account on Z machine", fable-cw5.53): the real selectors every pick reads
 * (`AccountSelectors`), over two Claude accounts on this Mac. Account two
 * has more room and holds Prefer for crew work, so any task not asked onto
 * account one takes account two.
 */

export const LAUNCH_NOW = Date.parse("2026-12-29T12:00:00Z");
export const LAUNCH_PROVIDER = "anthropic-claude";
export const LAUNCH_MODEL = "claude-fable-5-2";
/** A computer on the list that is out of reach in these tests. */
export const ULTRA = "ultra";

export function launchAccount(id: string, extra: Partial<AccountView> = {}): AccountView {
  return {
    id,
    providerId: LAUNCH_PROVIDER,
    kind: "subscription_oauth",
    label: `Account ${id}`,
    identity: `${id}@example.com`,
    enabled: true,
    connected: true,
    pinned: false,
    createdAt: 1,
    claudeLogin: "own-folder",
    ...extra,
  };
}

/** What a lane test says of the accounts beyond the launch tests' one model and one window. */
export type LaunchFleetFacts = {
  /** The models every account lists; absent, `LAUNCH_MODEL` alone. */
  models?: string[];
  /** An account's allowance windows by its id; `null` for an account with no reading. */
  windows?: Record<string, QuotaWindowView[] | null>;
  /** An account's Use when rule by its id. */
  rules?: Record<string, AccountUseWhen>;
  /** Agents the record counts on every account; absent, none. */
  agents?: number;
  /** As this Mac's facts read for real: a paused account lists nothing it serves. */
  pausedListsNothing?: true;
  /** The account model rules, kept by account id (docs/fork_account-models.md); absent, none. */
  modelRules?: AccountModelRules;
};

/** The rules' owner over rows kept in memory, as the settings table keeps them. */
export function modelLimitsOf(rules?: AccountModelRules): AccountModelLimits {
  const rows = new Map<string, unknown>();
  const limits = new AccountModelLimits({
    has: (key) => rows.has(key),
    get: (key) => rows.get(key),
    set: (key, value) => void rows.set(key, value),
    remove: (key) => void rows.delete(key),
    keys: () => [...rows.keys()],
  });
  if (rules) limits.save(rules);
  return limits;
}

function signIns(accounts: AccountView[], facts: LaunchFleetFacts): ComputerSignIns {
  return {
    providers: [],
    accounts,
    quota: {
      generatedAt: new Date(LAUNCH_NOW).toISOString(),
      fetchedAt: LAUNCH_NOW,
      providers: accounts
        .filter((account) => facts.windows?.[account.id] !== null)
        .map((account) => ({
          provider: "claude",
          label: "Claude",
          accountId: account.id,
          status: "ok" as const,
          stale: false,
          windows: facts.windows?.[account.id] ?? [
            {
              id: "five_hour",
              label: "5h",
              percentRemaining: account.pinned ? 90 : 20,
              resetsAtMs: LAUNCH_NOW + 3_600_000,
              windowSeconds: 5 * 3600,
            },
          ],
        })),
    },
    served: accounts
      .filter((account) => account.enabled || !facts.pausedListsNothing)
      .map((account) => ({
        accountId: account.id,
        models: (facts.models ?? [LAUNCH_MODEL]).map((id) => ({ provider: LAUNCH_PROVIDER, id })),
      })),
  };
}

/** This Mac's accounts as the crew attaches them; `tasks` is read late, once the crew is up. */
export function launchFleet(
  accounts: AccountView[],
  tasks: () => { get(taskId: string): unknown },
  facts: LaunchFleetFacts = {},
): {
  accounts: AccountAttachment;
  picked: AccountDecisionInput[];
  selectors: AccountSelectors;
} {
  const picked: AccountDecisionInput[] = [];
  const limits = modelLimitsOf(facts.modelRules);
  const said = signIns(accounts, facts);
  const selectors = new AccountSelectors({
    home: () => said,
    ...(facts.modelRules
      ? {
          accountModelRules: {
            rules: () => limits.rules(),
            key: () => limits.key(),
            // As the home reads it (`forkRouting`): the model the task's record names.
            taskModel: (taskId: string) => {
              const named = (tasks().get(taskId) as { model?: string | null } | undefined)?.model;
              return named ? parseOfferingKey(named) : undefined;
            },
          },
        }
      : {}),
    said: () => null,
    projectOf: () => null,
    accountAsk: (taskId) => accountAskReader(tasks())(taskId),
    accountForce: (taskId) => accountForceReader(tasks())(taskId),
    listedModels: () =>
      (facts.models ?? [LAUNCH_MODEL]).map((id) => ({ provider: LAUNCH_PROVIDER, id })),
    decisions: {
      recordAccount: (input: AccountDecisionInput) => picked.push(input),
      latestRouting: () => ({ provider: LAUNCH_PROVIDER, model: LAUNCH_MODEL }) as never,
    },
    marks: new SelectionMarks(() => LAUNCH_NOW),
    ...(facts.rules
      ? {
          useWhen: {
            rule: (key: string) => facts.rules?.[key],
            preferEnd: () => undefined,
            baseline: () => undefined,
            keepBaseline: () => {},
            agentsOn: () => facts.agents ?? 0,
            hereNow: () => false,
            lastHereAt: () => undefined,
          } satisfies UseWhenSource,
        }
      : {}),
    now: () => LAUNCH_NOW,
  });
  return {
    accounts: selectorsAttachment(selectors) as unknown as AccountAttachment,
    picked,
    selectors,
  };
}

/** One other computer on the list, `ultra`, which takes new work and is out of reach. */
export const ULTRA_OUT_OF_REACH = {
  computers: () => [ULTRA],
  nameOf: (id: string) => id,
  ownNameOf: () => undefined,
  takesNewWork: () => true,
  ready: () => false,
} as unknown as CrewMachines;
