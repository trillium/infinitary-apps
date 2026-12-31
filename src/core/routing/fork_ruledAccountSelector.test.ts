import type { AccountModelRules } from "@shared/fork_accountModels";
import type { QuotaSnapshotView } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { type AccountPool, AccountSelector, type AccountSelectorOptions } from "./accountRouter";
import { AccountModelLimits } from "./fork_accountModelLimits";
import { bindingForSearch, pickingFor } from "./fork_pickedModel";
import {
  accountsForSearch,
  RuledAccountSelector,
  reportUnderRules,
} from "./fork_ruledAccountSelector";

/**
 * The captain's ask (docs/fork_account-models.md), as one rule: a task never
 * runs a model on an account whose models rule leaves the model out, or on
 * an account other than the ones the model is kept to. No preference, admin
 * force, empty model list, spent sibling or run-out move passes it.
 *
 * A bounded check on the real code: every combination of three Claude
 * accounts' own rule, a lock on one model, their allowance, whether they
 * list their models, and the crew pin. It reads the functions that choose an
 * account on each path (`RuledAccountSelector`, the selector every computer's
 * accounts are chosen by), not the sessions that open with their answer.
 */

const CLAUDE = "anthropic-claude";
const ACCOUNTS = ["a", "b", "c"] as const;
type Account = (typeof ACCOUNTS)[number];
const FABLE = "claude-fable-5-2";
const OPUS = "claude-opus-5-6";
const MODELS = [FABLE, OPUS] as const;
const FABLE_FAMILY = `${CLAUDE}/claude-fable-*`;
const OPUS_ID = `${CLAUDE}/${OPUS}`;

/** Each rule an account may have, with the models it may then run, typed case by case from the captain's words. */
const OWN_RULES: readonly { rule: string[] | undefined; runs: readonly string[] }[] = [
  { rule: undefined, runs: [FABLE, OPUS] },
  { rule: [FABLE_FAMILY], runs: [FABLE] },
  { rule: [OPUS_ID], runs: [OPUS] },
  { rule: [FABLE_FAMILY, OPUS_ID], runs: [FABLE, OPUS] },
];
/** Each lock on Fable, with the accounts that may then run it; Opus is never locked here. */
const LOCKS: readonly { only: Record<string, string[]>; fableOn: readonly Account[] }[] = [
  { only: {}, fableOn: ACCOUNTS },
  { only: { [FABLE_FAMILY]: ["a"] }, fableOn: ["a"] },
  { only: { [FABLE_FAMILY]: ["b", "c"] }, fableOn: ["b", "c"] },
];
const PERCENTS = [0, 60] as const;

type Case = {
  rules: AccountModelRules;
  runs: Record<Account, readonly string[]>;
  fableOn: readonly Account[];
  percent: Record<Account, number>;
  /** Whether each account's sign-in lists its models; an unread list would otherwise stand in. */
  listed: boolean;
};

/** Whether the case's tables let `account` run `model`. */
const mayRun = (c: Case, account: string, model: string) =>
  c.runs[account as Account]?.includes(model) === true &&
  (model !== FABLE || c.fableOn.includes(account as Account));

function* cases(): Generator<Case> {
  for (const u of OWN_RULES)
    for (const v of OWN_RULES)
      for (const w of OWN_RULES)
        for (const lock of LOCKS)
          for (const x of PERCENTS)
            for (const y of PERCENTS)
              for (const z of PERCENTS)
                for (const listed of [true, false])
                  yield {
                    rules: {
                      accounts: {
                        ...(u.rule ? { a: u.rule } : {}),
                        ...(v.rule ? { b: v.rule } : {}),
                        ...(w.rule ? { c: w.rule } : {}),
                      },
                      only: lock.only,
                    },
                    runs: { a: u.runs, b: v.runs, c: w.runs },
                    fableOn: lock.fableOn,
                    percent: { a: x, b: y, c: z },
                    listed,
                  };
}

const describeCase = (c: Case, more: string) =>
  `${JSON.stringify(c.rules)} ${ACCOUNTS.map((id) => `${id}@${c.percent[id]}%`).join(" ")} listed:${c.listed} ${more}`;

const claudeSnapshot = (percent: Record<string, number>): QuotaSnapshotView => ({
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

function claudePool(
  ids: readonly string[],
  pinned?: string,
  paused: readonly string[] = [],
): AccountPool {
  return {
    list: (providerId) =>
      providerId === undefined || providerId === CLAUDE
        ? ids.map((id) => ({
            id,
            providerId: CLAUDE,
            label: id,
            enabled: !paused.includes(id),
          }))
        : [],
    pinnedAccount: () => pinned,
    connectedSync: () => true,
    withheldReason: () => undefined,
    markSelected: () => {},
  };
}

/** The rules' owner over rows kept in memory, as the settings table keeps them. */
function limitsOf(rules?: AccountModelRules): AccountModelLimits {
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

/** The selector every computer's accounts are chosen by, over the rules `limits` owns. */
const ruled = (limits: AccountModelLimits, options: AccountSelectorOptions) =>
  RuledAccountSelector.over(
    { rules: () => limits.rules(), key: () => limits.key() },
    null,
    options,
  );

const bothModels = (ids: readonly string[]) =>
  ids.map((accountId) => ({
    accountId,
    models: MODELS.map((id) => ({ provider: CLAUDE, id })),
  }));

describe("the account model rules, across every bounded case", () => {
  it("binds a model, by spawn, resume, run-out move or forced launch, only to an account the rules let run it", async () => {
    // The task's newest routed model, which a resume that lost its account picks again for.
    let routed: string = FABLE;
    const decisions = {
      recordAccount: () => 0,
      latestRouting: () => ({ provider: CLAUDE, model: routed }) as never,
    };
    const limits = limitsOf();
    let checked = 0;
    let bound = 0;
    let helped = 0;
    let refused = 0;
    for (const c of cases()) {
      limits.save(c.rules);
      for (const pinned of [undefined, ...ACCOUNTS]) {
        const selector = ruled(limits, {
          pool: claudePool(ACCOUNTS, pinned),
          quota: { latest: () => claudeSnapshot(c.percent) },
          flagshipAccountId: () => null,
          decisions: decisions as never,
          // An unread list is the case an account would otherwise stand in for any model.
          accountModels: () => (c.listed ? bothModels(ACCOUNTS) : []),
          // A task named for an account is asked onto it with the admin force.
          accountAsk: (taskId) => taskId.match(/^forced-(\w)$/)?.[1],
          accountForce: (taskId) => taskId.match(/^forced-(\w)$/)?.[1],
        });
        for (const model of MODELS) {
          const context = describeCase(c, `pin:${pinned} ${model}`);
          routed = model;
          checked += 1;
          const spawn = (await selector.pickForSpawn("task-1", CLAUDE, { model })).accountId;
          if (spawn !== undefined) {
            bound += 1;
            expect(mayRun(c, spawn, model), `spawn ${spawn} ${context}`).toBe(true);
          }
          // And never stricter than the rule: an account the tables let run
          // the model, with allowance left, means a spawn binds one.
          if (ACCOUNTS.some((id) => mayRun(c, id, model) && c.percent[id] > 0))
            expect(spawn, `spawn bound nothing ${context}`).toBeDefined();
          // A helper call (a question, a search, a move home) names its model beside the pick, not in it.
          const helper = await pickingFor({ provider: CLAUDE, id: model }, () =>
            selector.selectForSpawn("helper-1", CLAUDE),
          );
          if (helper !== undefined) {
            helped += 1;
            expect(mayRun(c, helper, model), `helper ${helper} ${context}`).toBe(true);
          }
          if (ACCOUNTS.some((id) => mayRun(c, id, model) && c.percent[id] > 0))
            expect(helper, `helper bound nothing ${context}`).toBeDefined();
          // A pick nobody named a model for never lands on an account kept to a list.
          const unnamed = await selector.selectForSpawn("helper-2", CLAUDE);
          if (unnamed !== undefined)
            expect(c.rules.accounts[unnamed], `unnamed ${unnamed} ${context}`).toBeUndefined();
          const ranked = selector.crewAccount(CLAUDE, model);
          if (ranked !== undefined)
            expect(mayRun(c, ranked, model), `routing ${ranked} ${context}`).toBe(true);
          for (const id of ACCOUNTS) {
            expect(
              selector.offersModel(id, { provider: CLAUDE, id: model }),
              `offers ${id} ${context}`,
            ).toBe(mayRun(c, id, model));
            if (selector.servesNow(id, { provider: CLAUDE, id: model }, null))
              expect(mayRun(c, id, model), `serves ${id} ${context}`).toBe(true);
            const resumed = (
              await selector.reselectForResume("task-1", id, { provider: CLAUDE, id: model })
            ).accountId;
            if (resumed !== undefined)
              expect(mayRun(c, resumed, model), `resume ${resumed} from ${id} ${context}`).toBe(
                true,
              );
            // A conversation on an account the rules let run its model stays there.
            if (mayRun(c, id, model)) expect(resumed, `resume left ${id} ${context}`).toBe(id);
            const moved = selector.runOutTarget(CLAUDE, id, model, null);
            if (moved !== undefined)
              expect(mayRun(c, moved, model), `run-out ${moved} from ${id} ${context}`).toBe(true);
            // The admin force passes pause, Use on and Use when; it does not pass this rule.
            const forced = (await selector.pickForSpawn(`forced-${id}`, CLAUDE, { model }))
              .accountId;
            if (forced !== undefined) {
              expect(forced, `forced onto ${id} ${context}`).toBe(id);
              expect(mayRun(c, forced, model), `forced ${forced} ${context}`).toBe(true);
            } else if (!mayRun(c, id, model)) refused += 1;
          }
        }
      }
    }
    // The sweep is not vacuous: it bound accounts, and refused forced launches.
    expect(checked).toBe(4 ** 3 * 3 * 2 ** 3 * 2 * 4 * 2);
    expect(bound).toBeGreaterThan(checked / 2);
    expect(helped).toBeGreaterThan(checked / 2);
    expect(refused).toBeGreaterThan(1000);
  }, 120_000);
});

describe("the account model rules, case by case", () => {
  const fable = { model: FABLE };
  const selectorOver = (
    limits: AccountModelLimits,
    options: {
      percent?: Record<string, number>;
      pinned?: string;
      paused?: readonly string[];
      lists?: { accountId: string; models: { provider: string; id: string }[] }[];
      decisions?: DecisionStore;
      /** The task's newest routed model; absent, the task was never routed. */
      routed?: string;
    } = {},
  ) =>
    ruled(limits, {
      pool: claudePool(["a", "b"], options.pinned, options.paused),
      quota: { latest: () => claudeSnapshot(options.percent ?? { a: 60, b: 60 }) },
      flagshipAccountId: () => null,
      decisions:
        options.decisions ??
        (options.routed
          ? ({
              recordAccount: () => 0,
              latestRouting: () => ({ provider: CLAUDE, model: options.routed }),
            } as never)
          : new DecisionStore(openInMemoryDatabase())),
      accountModels: () => options.lists ?? bothModels(["a", "b"]),
    });

  // The captain's first use: one account runs Fable and nothing else, and no other account runs Fable.
  const FIRST_USE: AccountModelRules = {
    accounts: { a: [FABLE_FAMILY] },
    only: { [FABLE_FAMILY]: ["a"] },
  };

  it("runs Fable on the one account kept for it and everything else on the other", async () => {
    const selector = selectorOver(limitsOf(FIRST_USE));
    expect((await selector.pickForSpawn("task-1", CLAUDE, fable)).accountId).toBe("a");
    expect((await selector.pickForSpawn("task-2", CLAUDE, { model: OPUS })).accountId).toBe("b");
  });

  it("passes over the preferred, roomier account for a model outside its list", async () => {
    const selector = selectorOver(limitsOf(FIRST_USE), {
      pinned: "a",
      percent: { a: 95, b: 10 },
      // Its list is unread, so without the rule it would stand in for any model.
      lists: [],
    });
    expect((await selector.pickForSpawn("task-1", CLAUDE, { model: OPUS })).accountId).toBe("b");
  });

  it("starts a locked model on no other account while its account is spent or paused", async () => {
    const limits = limitsOf(FIRST_USE);
    const spent = selectorOver(limits, { percent: { a: 0, b: 90 } });
    expect((await spent.pickForSpawn("task-1", CLAUDE, fable)).accountId).toBeUndefined();
    expect(spent.runOutTarget(CLAUDE, "a", FABLE, null)).toBeUndefined();
    expect(spent.servesNow("b", { provider: CLAUDE, id: FABLE }, null)).toBe(false);
    const paused = selectorOver(limits, { paused: ["a"] });
    expect((await paused.pickForSpawn("task-1", CLAUDE, fable)).accountId).toBeUndefined();
    // The other account's own work is untouched.
    expect((await paused.pickForSpawn("task-2", CLAUDE, { model: OPUS })).accountId).toBe("b");
  });

  const HAIKU = { provider: CLAUDE, id: "claude-haiku-5-5" };

  it("reads a pick that names no model for the model its caller says it is for", async () => {
    // A decision question, a program's question, a web search and a move home choose
    // a model first, then ask for an account of its provider.
    const selector = selectorOver(limitsOf(FIRST_USE), { percent: { a: 95, b: 10 } });
    expect(await pickingFor(HAIKU, () => selector.selectForSpawn("ask-1", CLAUDE))).toBe("b");
    expect(
      await pickingFor({ provider: CLAUDE, id: FABLE }, () =>
        selector.selectForSpawn("ask-2", CLAUDE),
      ),
    ).toBe("a");
    // The model's one account is spent: the call binds no other.
    const spent = selectorOver(limitsOf(FIRST_USE), { percent: { a: 0, b: 90 } });
    expect(
      await pickingFor({ provider: CLAUDE, id: FABLE }, () =>
        spent.selectForSpawn("ask-3", CLAUDE),
      ),
    ).toBeUndefined();
  });

  it("reads a pick nobody named a model for as a model no rule names", async () => {
    const listed = selectorOver(limitsOf(FIRST_USE), { percent: { a: 95, b: 10 } });
    expect(await listed.selectForSpawn("ask-1", CLAUDE)).toBe("b");
    // A search row with no model of its own is such a pick.
    expect(
      await bindingForSearch(CLAUDE, undefined, () => listed.selectForSpawn("ask-2", CLAUDE)),
    ).toBe("b");
    // A model kept to an account puts no list on any account, so each still takes such a pick.
    const locked = selectorOver(limitsOf({ accounts: {}, only: { [FABLE_FAMILY]: ["b"] } }), {
      percent: { a: 95, b: 10 },
    });
    expect(await locked.selectForSpawn("ask-3", CLAUDE)).toBe("a");
  });

  it("leaves a model-less pick's choice as it was while no rule keeps an account from its model", async () => {
    for (const percent of [
      { a: 95, b: 10 },
      { a: 10, b: 95 },
      { a: 0, b: 40 },
    ]) {
      const options: AccountSelectorOptions = {
        pool: claudePool(["a", "b"]),
        quota: { latest: () => claudeSnapshot(percent) },
        flagshipAccountId: () => "a",
        decisions: new DecisionStore(openInMemoryDatabase()),
        accountModels: () => bothModels(["a", "b"]),
      };
      const plain = await new AccountSelector(options).selectForSpawn("ask-1", CLAUDE);
      // Haiku is on no list and kept to no account, so both accounts may run it.
      const only = { accounts: {}, only: { [FABLE_FAMILY]: ["a"] } };
      const under = ruled(limitsOf(only), options);
      expect(await pickingFor(HAIKU, () => under.selectForSpawn("ask-1", CLAUDE))).toBe(plain);
      expect(await under.selectForSpawn("ask-2", CLAUDE)).toBe(plain);
    }
  });

  it("offers a search its caller's own account only while the rules let it run the search's model", async () => {
    const selector = selectorOver(limitsOf(FIRST_USE));
    const accounts = [{ id: "a" }, { id: "b" }];
    const forSearch = (model: { provider: string; id: string } | undefined) =>
      bindingForSearch(CLAUDE, model, () =>
        accountsForSearch(selector, accounts).map((account) => account.id),
      );
    expect(forSearch(HAIKU)).toEqual(["b"]);
    expect(forSearch({ provider: CLAUDE, id: FABLE })).toEqual(["a"]);
    // A search with no model of its own runs on no account kept to a list.
    expect(forSearch(undefined)).toEqual(["b"]);
    // Outside a search's bind, the list is the vault's own.
    expect(accountsForSearch(selector, accounts)).toEqual(accounts);
  });

  it("names the rule that passed an account over in the pick's record", async () => {
    const db = openInMemoryDatabase();
    const selector = selectorOver(limitsOf(FIRST_USE), { decisions: new DecisionStore(db) });
    const reasonsOf = (taskId: string) =>
      (
        db
          .prepare("SELECT reasons_json FROM decisions WHERE kind = 'account' AND task_id = ?")
          .get(taskId) as { reasons_json: string }
      ).reasons_json;
    (await selector.pickForSpawn("task-1", CLAUDE, { model: OPUS })).record();
    expect(reasonsOf("task-1")).toContain("skipped a: its models rule lists only claude-fable-*");
    (await selector.pickForSpawn("task-2", CLAUDE, fable)).record();
    expect(reasonsOf("task-2")).toContain("skipped b: claude-fable-* is kept to another account");
  });

  it("holds a task on the rule when the only account that may run its model has no room", () => {
    const selector = selectorOver(limitsOf(FIRST_USE), { percent: { a: 0, b: 90 } });
    expect(selector.ruleHold("task-1", { provider: CLAUDE, id: FABLE })).toEqual({
      accountModels: FABLE,
    });
    // While the kept account has room, nothing is held.
    const open = selectorOver(limitsOf(FIRST_USE));
    expect(open.ruleHold("task-1", { provider: CLAUDE, id: FABLE })).toBeUndefined();
  });

  it("lets a resume go from an account a new rule forbids, and keeps one it allows", async () => {
    const limits = limitsOf();
    const selector = selectorOver(limits, { routed: OPUS });
    const opus = { provider: CLAUDE, id: OPUS };
    expect(await selector.reselectForResume("task-1", "a", opus)).toEqual({
      accountId: "a",
      changed: false,
    });
    limits.save(FIRST_USE);
    const moved = await selector.reselectForResume("task-1", "a", opus);
    expect(moved.accountId).toBe("b");
    expect(moved.changed).toBe(true);
    // A resume that names no model reads the rules for the task's newest routed one.
    expect((await selector.reselectForResume("task-1", "a")).accountId).toBe("b");
    expect(await selector.reselectForResume("task-1", "b")).toEqual({
      accountId: "b",
      changed: false,
    });
  });

  it("holds a resume on the rule when no account that may run its model is left", async () => {
    const selector = selectorOver(limitsOf(FIRST_USE), {
      routed: FABLE,
      percent: { a: 0, b: 90 },
    });
    const held = await selector.reselectForResume("task-1", "b", { provider: CLAUDE, id: FABLE });
    expect(held.accountId).toBeUndefined();
    expect(held.leftOut).toBe(true);
    expect(held.held).toEqual({ accountModels: FABLE });
  });

  it("reads a changed rule as a change, so a waiting task tries again", () => {
    const limits = limitsOf();
    const selector = selectorOver(limits);
    const before = selector.servingState();
    limits.save(FIRST_USE);
    const ruled = selector.servingState();
    expect(ruled).not.toBe(before);
    limits.setOn(false);
    expect(selector.servingState()).not.toBe(ruled);
  });

  it("applies no rule while the feature's switch is off, and keeps the saved rules", async () => {
    const limits = limitsOf(FIRST_USE);
    limits.setOn(false);
    const selector = selectorOver(limits, { percent: { a: 0, b: 90 } });
    expect((await selector.pickForSpawn("task-1", CLAUDE, fable)).accountId).toBe("b");
    expect(limits.saved()).toEqual(FIRST_USE);
    limits.setOn(true);
    expect((await selector.pickForSpawn("task-1", CLAUDE, fable)).accountId).toBeUndefined();
  });
});

describe("a computer that runs work's report, as the rules leave it", () => {
  const models = (ids: string[]) => ids.map((id) => ({ provider: CLAUDE, id }));
  const report = (x: string[], y: string[] = x) => ({
    accounts: [
      { id: "x", providerId: CLAUDE },
      { id: "y", providerId: CLAUDE },
    ],
    served: [
      { accountId: "x", models: models(x) },
      { accountId: "y", models: models(y) },
    ],
  });
  const CATALOG = [FABLE, OPUS].map((id) => ({ provider: CLAUDE, id, name: id }));
  const under = (rules: AccountModelRules, deviceId: string, said: ReturnType<typeof report>) =>
    reportUnderRules(rules, deviceId, said as never, CATALOG) as ReturnType<typeof report> | null;

  it("narrows each account's list by its own key there", () => {
    const rules: AccountModelRules = {
      accounts: { "x@dev-1": [FABLE_FAMILY] },
      only: { [FABLE_FAMILY]: ["x@dev-1"] },
    };
    expect(under(rules, "dev-1", report([FABLE, OPUS]))?.served).toEqual([
      { accountId: "x", models: models([FABLE]) },
      { accountId: "y", models: models([OPUS]) },
    ]);
    // The same ids on another computer are other accounts: the lock keeps Fable from both.
    expect(under(rules, "dev-2", report([FABLE, OPUS]))?.served).toEqual([
      { accountId: "x", models: models([OPUS]) },
      { accountId: "y", models: models([OPUS]) },
    ]);
  });

  it("drops an account every model of which a rule forbids, so nothing stands in for it", () => {
    const rules: AccountModelRules = { accounts: {}, only: { [FABLE_FAMILY]: ["x@dev-1"] } };
    expect(under(rules, "dev-1", report([FABLE]))?.served).toEqual([
      { accountId: "x", models: models([FABLE]) },
    ]);
  });

  it("gives an account that lists nothing the catalog its rules leave it, never the whole of it", () => {
    const rules: AccountModelRules = { accounts: { "y@dev-1": [OPUS_ID] }, only: {} };
    const served = under(rules, "dev-1", report([FABLE, OPUS], []))?.served;
    expect(served?.[1]?.models.map((model) => model.id)).toEqual([OPUS]);
    // An account no rule reaches keeps its row as it said it.
    expect(served?.[0]).toEqual({ accountId: "x", models: models([FABLE, OPUS]) });
  });

  it("leaves a report as it is while no rule could reach its accounts", () => {
    const said = report([FABLE, OPUS]);
    expect(under({ accounts: {}, only: {} }, "dev-1", said)).toBe(said);
    expect(reportUnderRules({ accounts: {}, only: {} }, "dev-1", null, CATALOG)).toBeNull();
    // A rule on another computer's account reaches none of this one's.
    expect(under({ accounts: { "x@dev-2": [OPUS_ID] }, only: {} }, "dev-1", said)).toBe(said);
  });
});

describe("this computer's routing pool, as the rules leave it", () => {
  const lists = (a: string[], b: string[]) => [
    { accountId: "a", models: a.map((id) => ({ provider: CLAUDE, id })) },
    { accountId: "b", models: b.map((id) => ({ provider: CLAUDE, id })) },
  ];
  const pool = [FABLE, OPUS].map((id) => ({ provider: CLAUDE, id }));
  const custom = { provider: "my-provider", id: "my-model" };

  it("keeps a model while an account that lists it may run it", () => {
    const limits = limitsOf({ accounts: { a: [FABLE_FAMILY] }, only: { [FABLE_FAMILY]: ["a"] } });
    expect(limits.pool(lists([FABLE, OPUS], [FABLE, OPUS]), [...pool, custom])).toEqual([
      ...pool,
      custom,
    ]);
  });

  it("drops a model no account that lists it may run, and leaves one no account lists", () => {
    const limits = limitsOf({ accounts: {}, only: { [FABLE_FAMILY]: ["a"] } });
    // The one account kept for Fable is paused, so it lists nothing: Fable is not offered.
    expect(limits.pool(lists([], [FABLE, OPUS]), [...pool, custom])).toEqual([
      { provider: CLAUDE, id: OPUS },
      custom,
    ]);
  });
});
