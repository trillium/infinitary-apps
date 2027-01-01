import type { AccountModelRules } from "@shared/fork_accountModels";
import type { QuotaSnapshotView } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { modelLimitsOf } from "../../../tests/helpers/fork_launchFleet";
import { RuledAccountSelector } from "../routing/fork_ruledAccountSelector";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { QuestionTurns } from "./questionTurns";
import type { SessionSpec } from "./session";

/**
 * A decision question and a program's question under the account model
 * rules (docs/fork_account-models.md). Both ask through `QuestionTurns`,
 * which chooses a model and then takes an account of its provider, so that
 * account is one the rules let run the model. The question turns and the
 * selector are the real ones, wired as the home wires them
 * (`homeQuestions`); the session is a stand-in at the session seam that
 * records the account and model it was opened on.
 */

const CLAUDE = "anthropic-claude";
const FABLE = { provider: CLAUDE, id: "claude-fable-5-2" };
const HAIKU = { provider: CLAUDE, id: "claude-haiku-5-5" };
const FABLE_FAMILY = `${CLAUDE}/claude-fable-*`;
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

/** Question turns over two Claude accounts, `shared` with the most room, under the rules given. */
function questions(rules: AccountModelRules, percent = { shared: 95, personal: 20 }) {
  const limits = modelLimitsOf(rules);
  const selector = RuledAccountSelector.over(
    { rules: () => limits.rules(), key: () => limits.key() },
    null,
    {
      pool: {
        list: (providerId) =>
          !providerId || providerId === CLAUDE
            ? ["shared", "personal"].map((id) => ({
                id,
                providerId: CLAUDE,
                label: id,
                enabled: true,
              }))
            : [],
        pinnedAccount: () => undefined,
        connectedSync: () => true,
        withheldReason: () => undefined,
        markSelected: () => {},
      },
      quota: { latest: () => snapshot(percent) },
      flagshipAccountId: () => null,
      decisions: new DecisionStore(openInMemoryDatabase()),
    },
  );
  const opened: SessionSpec[] = [];
  const turns = new QuestionTurns({
    homeDir: "/synthetic",
    availableModels: () => [
      { ...FABLE, slot: "high" },
      { ...HAIKU, slot: "low" },
    ],
    quotaModels: () => undefined,
    selectAccount: (taskId, providerId) => selector.selectForSpawn(taskId, providerId),
    managed: (providerId) => providerId === CLAUDE,
    flagshipAccountId: () => null,
    runtimeFor: async () => ({}) as never,
    sessions: {
      claude: {
        backend: "claude",
        controlProfile: {
          steer: "native",
          interruptGranularity: "turn",
          quotaEvents: false,
          backgroundWork: "host",
          failureSignals: "text",
        },
        open: async (spec) => {
          opened.push(spec);
          let listener: (event: unknown) => void = () => {};
          return {
            subscribe: (heard: (event: unknown) => void) => {
              listener = heard;
              return () => {};
            },
            prompt: async () => {
              listener({ type: "turn_end", taskId: "task-1" });
              listener({ type: "turn_closed", taskId: "task-1", text: "yes" });
            },
            abort: async () => {},
            dispose: () => {},
          } as never;
        },
      },
    },
  });
  const ask = (named?: typeof FABLE) =>
    turns.turn({
      attribution: "task-1",
      instruction: "Answer yes or no.",
      text: "Is it so?",
      signal: new AbortController().signal,
      ...(named ? { named } : {}),
    });
  return { ask, ran: () => opened.map((spec) => [spec.binding.accountId, spec.model?.id]) };
}

describe("a question's one turn under the account model rules", () => {
  it("answers on an account that may run the model the walk chose", async () => {
    const { ask, ran } = questions(FIRST_USE);
    expect(await ask()).toMatchObject({ text: "yes", source: `${CLAUDE}/${HAIKU.id}` });
    // `shared` has the most room, and may run only Fable: the cheapest model's question passes it over.
    expect(ran()).toEqual([["personal", HAIKU.id]]);
  });

  it("answers a named model on the account it is kept to, and on no other while that one is spent", async () => {
    const kept = questions(FIRST_USE, { shared: 5, personal: 90 });
    await kept.ask(FABLE);
    expect(kept.ran()).toEqual([["shared", FABLE.id]]);
    // Fable's one account is spent: the named model binds no other, and the walk answers on a model an account may run.
    const spent = questions(FIRST_USE, { shared: 0, personal: 90 });
    expect(await spent.ask(FABLE)).toMatchObject({ source: `${CLAUDE}/${HAIKU.id}` });
    expect(spent.ran()).toEqual([["personal", HAIKU.id]]);
  });

  it("answers on no account while the rules keep every account from every model it could ask", async () => {
    const { ask, ran } = questions({
      accounts: { shared: [`${CLAUDE}/claude-opus-*`], personal: [`${CLAUDE}/claude-opus-*`] },
      only: {},
    });
    expect(await ask()).toEqual({ failed: "no-model" });
    expect(ran()).toEqual([]);
  });

  it("chooses as it did before while no rule is saved", async () => {
    const { ask, ran } = questions({ accounts: {}, only: {} });
    await ask();
    expect(ran()).toEqual([["shared", HAIKU.id]]);
  });
});
