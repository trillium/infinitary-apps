import {
  AccountSelectors,
  SelectionMarks,
  selectorsAttachment,
} from "@core/computers/accountChoice";
import { accountAskReader } from "@core/computers/fork_accountAsk";
import type { AccountAttachment } from "@core/orchestrator/crewSupervisorOptions";
import type { CrewMachines } from "@core/placed/crewMachines";
import type { AccountDecisionInput } from "@core/storage/decisionStore";
import type { AccountView } from "@shared/accounts";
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

function signIns(accounts: AccountView[]): ComputerSignIns {
  return {
    providers: [],
    accounts,
    quota: {
      generatedAt: new Date(LAUNCH_NOW).toISOString(),
      fetchedAt: LAUNCH_NOW,
      providers: accounts.map((account) => ({
        provider: "claude",
        label: "Claude",
        accountId: account.id,
        status: "ok" as const,
        stale: false,
        windows: [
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
    served: accounts.map((account) => ({
      accountId: account.id,
      models: [{ provider: LAUNCH_PROVIDER, id: LAUNCH_MODEL }],
    })),
  };
}

/** This Mac's accounts as the crew attaches them; `tasks` is read late, once the crew is up. */
export function launchFleet(
  accounts: AccountView[],
  tasks: () => { get(taskId: string): unknown },
): { accounts: AccountAttachment; picked: AccountDecisionInput[] } {
  const picked: AccountDecisionInput[] = [];
  const said = signIns(accounts);
  const selectors = new AccountSelectors({
    home: () => said,
    said: () => null,
    projectOf: () => null,
    accountAsk: (taskId) => accountAskReader(tasks())(taskId),
    decisions: {
      recordAccount: (input: AccountDecisionInput) => picked.push(input),
      latestRouting: () => ({ provider: LAUNCH_PROVIDER, model: LAUNCH_MODEL }) as never,
    },
    marks: new SelectionMarks(() => LAUNCH_NOW),
    now: () => LAUNCH_NOW,
  });
  return { accounts: selectorsAttachment(selectors) as unknown as AccountAttachment, picked };
}

/** One other computer on the list, `ultra`, which takes new work and is out of reach. */
export const ULTRA_OUT_OF_REACH = {
  computers: () => [ULTRA],
  nameOf: (id: string) => id,
  ownNameOf: () => undefined,
  takesNewWork: () => true,
  ready: () => false,
} as unknown as CrewMachines;
