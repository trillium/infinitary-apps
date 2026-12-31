import type { AccountModelRules } from "@shared/fork_accountModels";
import type { QuotaSnapshotView } from "@shared/quota";
import type { WebSearchChoice } from "@shared/webSearch";
import { describe, expect, it } from "vitest";
import { modelLimitsOf } from "../../../tests/helpers/fork_launchFleet";
import { accountsForSearch, RuledAccountSelector } from "../routing/fork_ruledAccountSelector";
import type { ModelSession, SessionEvent, SessionFactory, SessionSpec } from "../session/session";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { homeWebSearch } from "./homeWebSearch";

/**
 * A Claude web search under the account model rules
 * (docs/fork_account-models.md): the search chooses its model first and then
 * takes an account, so that account is one the rules let run the model. The
 * search service and the selector are the real ones, wired as the home wires
 * them (`openHomeCrewTools`); the Claude session is a stand-in at the session
 * seam that records the account and model it was opened on.
 */

const CLAUDE = "anthropic-claude";
const FABLE = { provider: CLAUDE, id: "claude-fable-5-2" };
const OPUS = { provider: CLAUDE, id: "claude-opus-5-6" };
const HAIKU = { provider: CLAUDE, id: "claude-haiku-5-5" };
const FABLE_FAMILY = `${CLAUDE}/claude-fable-*`;
const PAGE = "https://www.electronjs.org/docs/latest/api/browser-window";
/** The captain's first use: `shared` runs Fable and nothing else, and only it runs Fable. */
const FIRST_USE: AccountModelRules = {
  accounts: { shared: [FABLE_FAMILY] },
  only: { [FABLE_FAMILY]: ["shared"] },
};

const snapshot = (percent: Record<string, number>): QuotaSnapshotView => ({
  generatedAt: "2026-12-30T12:00:00Z",
  fetchedAt: Date.parse("2026-12-30T12:00:00Z"),
  providers: Object.keys(percent).map((id) => ({
    provider: "claude",
    label: "Claude",
    accountId: id,
    accountLabel: id,
    status: "ok" as const,
    stale: false,
    windows: [{ id: "weekly", label: "weekly", percentRemaining: percent[id] ?? 0 }],
  })),
});

/** The home's search over two Claude accounts, `shared` with the most room, under the rules given. */
function home(rules: AccountModelRules, choice: WebSearchChoice = { codex: false, exa: false }) {
  const accounts = ["shared", "personal"].map((id) => ({
    id,
    providerId: CLAUDE,
    label: id,
    enabled: true,
  }));
  const limits = modelLimitsOf(rules);
  const selector = RuledAccountSelector.over(
    { rules: () => limits.rules(), key: () => limits.key() },
    null,
    {
      pool: {
        list: (providerId) => (!providerId || providerId === CLAUDE ? accounts : []),
        pinnedAccount: () => undefined,
        connectedSync: () => true,
        withheldReason: () => undefined,
        markSelected: () => {},
      },
      quota: { latest: () => snapshot({ shared: 95, personal: 20 }) },
      flagshipAccountId: () => null,
      decisions: new DecisionStore(openInMemoryDatabase()),
    },
  );
  const opened: SessionSpec[] = [];
  const claude = {
    open: async (spec: SessionSpec) => {
      opened.push(spec);
      const listeners: ((event: SessionEvent) => void)[] = [];
      return {
        subscribe: (listener: (event: SessionEvent) => void) => {
          listeners.push(listener);
          return () => {};
        },
        prompt: async () => {
          spec.clientSearch?.onResult({
            results: [{ tool_use_id: "srvtoolu_1", content: [{ title: "A page", url: PAGE }] }],
          });
          for (const listener of listeners)
            listener({ type: "turn_end", usage: { input: 9, output: 4 } } as SessionEvent);
        },
        abort: async () => {},
        dispose: () => {},
      } as unknown as ModelSession;
    },
  } as unknown as SessionFactory;
  const service = homeWebSearch({
    choice: () => choice,
    accounts: (providerId) =>
      accountsForSearch(
        selector,
        accounts.filter((account) => account.providerId === providerId),
      ),
    sessions: { claude },
    bindAccount: async () => {
      throw new Error("No Codex account is asked here.");
    },
    selectAccount: (taskId, providerId) => selector.selectForSpawn(taskId, providerId),
    availableModels: () => [
      { ...OPUS, slot: "high" },
      { ...FABLE, slot: "high" },
      { ...HAIKU, slot: "low" },
    ],
    catalog: () => [],
    recordUsage: () => {},
    exaUrl: "http://127.0.0.1:9/mcp",
    fetch: async () => {
      throw new Error("Exa Free must not be asked here.");
    },
  });
  return { service, ran: () => opened.map((spec) => [spec.binding.accountId, spec.model]) };
}

describe("a Claude web search under the account model rules", () => {
  it("runs for another provider's crewmate on an account that may run the search's model", async () => {
    const { service, ran } = home(FIRST_USE);
    const answer = await service.search(
      { taskId: "task-1", accountId: "acct-xai", model: { provider: "xai", id: "grok-5" } },
      "electron showInactive",
    );
    expect(answer.source).toBe("claude");
    // `shared` has the most room, and may run only Fable: the cheapest model's search passes it over.
    expect(ran()).toEqual([["personal", HAIKU]]);
  });

  it("keeps a Claude crewmate's own account only while the rules let it run the model it searches with", async () => {
    const own = home(FIRST_USE);
    await own.service.search(
      { taskId: "task-1", own: "claude", accountId: "shared", model: FABLE },
      "electron showInactive",
    );
    expect(own.ran()).toEqual([["shared", FABLE]]);
    // A rule saved since its conversation opened keeps that account from its model: the policy's pick answers.
    const kept = home(FIRST_USE);
    await kept.service.search(
      { taskId: "task-2", own: "claude", accountId: "shared", model: OPUS },
      "electron showInactive",
    );
    expect(kept.ran()).toEqual([["personal", OPUS]]);
  });

  it("searches on no account while the rules keep every account from the search's model", async () => {
    const { service, ran } = home({
      accounts: { shared: [FABLE_FAMILY], personal: [`${CLAUDE}/claude-opus-*`] },
      only: {},
    });
    const answer = await service.search(
      { taskId: "task-1", accountId: "acct-xai", model: { provider: "xai", id: "grok-5" } },
      "electron showInactive",
    );
    expect(ran()).toEqual([]);
    expect(answer.source).not.toBe("claude");
  });

  it("chooses as it did before while no rule is saved", async () => {
    const { service, ran } = home({ accounts: {}, only: {} });
    await service.search(
      { taskId: "task-1", accountId: "acct-xai", model: { provider: "xai", id: "grok-5" } },
      "electron showInactive",
    );
    expect(ran()).toEqual([["shared", HAIKU]]);
  });
});
