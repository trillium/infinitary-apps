import type { AccountView } from "@shared/accounts";
import type { AccountUseWhen } from "@shared/accountUseWhen";
import { ACTIONS } from "@shared/actions";
import { type Said, said } from "@shared/i18n/said";
import type { QuotaProviderView, QuotaSnapshotView } from "@shared/quota";
import type { ComputerSignIns } from "@shared/signIns";
import { describe, expect, it } from "vitest";
import {
  AccountSelectors,
  choiceThere,
  limitsThere,
  SelectionMarks,
} from "../computers/accountChoice";
import { limitWaitFor } from "../orchestrator/useOnHold";
import { parseClaudeUsage } from "../quota/providers/claude";
import type { QuotaService } from "../quota/quotaService";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { type AccountPool, AccountSelector } from "./accountRouter";
import { computerPool, type PoolChoice } from "./computerPool";
import { createFableAccount } from "./fableAccount";
import { Router } from "./router";

// The captain's ask (FORK-918): one Claude account serves only Fable until it
// runs out of Fable, the other does the building on Sonnet, only one account
// is used on Fable, and the two swap the next week.

const CLAUDE = "anthropic-claude";
const FABLE = "claude-fable-5-2";
const SONNET = "claude-sonnet-5-5";
const PLANS = "plans@example.com";
const BUILDS = "builds@example.com";
const NOW = Date.parse("2026-12-14T17:00:00Z");
const WEEK = 7 * 24 * 60 * 60 * 1000;

/**
 * A Claude account's reading as the usage response gives it (the live shape
 * `parseClaudeUsage` reads: a session, the weekly and Fable's own weekly
 * limit), with `used` percents of the weekly and of Fable's.
 */
function claudeReading(accountId: string, used: { weekly: number; fable: number }) {
  const resets = "2026-12-17T17:00:00Z";
  const { windows } = parseClaudeUsage(
    {
      limits: [
        { kind: "session", group: "session", percent: 5, resets_at: "2026-12-14T20:00:00Z" },
        { kind: "weekly_all", group: "weekly", percent: used.weekly, resets_at: resets },
        {
          kind: "weekly_scoped",
          group: "weekly",
          percent: used.fable,
          resets_at: resets,
          scope: { model: { id: null, display_name: "Fable" } },
        },
      ],
    },
    NOW,
  );
  return {
    provider: "claude",
    label: "Claude",
    accountId,
    accountLabel: accountId,
    status: "ok" as const,
    stale: false,
    windows,
  } satisfies QuotaProviderView;
}

const snapshotOf = (providers: QuotaProviderView[]): QuotaSnapshotView => ({
  generatedAt: new Date(NOW).toISOString(),
  fetchedAt: NOW,
  providers,
});

/** This Mac's two Claude accounts, each signed in to its own login. */
const ACCOUNTS = [
  { id: "acct_plans", login: PLANS },
  { id: "acct_builds", login: BUILDS },
];

function claudePool(connected: Record<string, boolean> = {}): AccountPool {
  return {
    list: (providerId) =>
      ACCOUNTS.filter(() => providerId === undefined || providerId === CLAUDE).map((account) => ({
        id: account.id,
        providerId: CLAUDE,
        label: account.login,
        enabled: true,
      })),
    pinnedAccount: () => undefined,
    connectedSync: (accountId) => connected[accountId],
    withheldReason: () => undefined,
    markSelected: () => {},
  };
}

function claudeSelector(options: {
  readings: () => QuotaProviderView[];
  holder: () => string | undefined;
  connected?: Record<string, boolean>;
  decisions?: DecisionStore;
  /** The models each account's sign-in lists, as its status check reads them; absent, none has a list yet. */
  listed?: Record<string, string[]>;
  /** Each account's Use when rule; absent, every account serves whenever it is allowed. */
  rules?: Record<string, AccountUseWhen>;
  /** The selector's clock; absent, NOW. */
  now?: number;
}) {
  const { listed, rules } = options;
  return new AccountSelector({
    pool: claudePool(options.connected),
    ...(rules
      ? {
          useWhen: {
            rule: (accountId) => rules[accountId],
            preferEnd: () => undefined,
            baseline: () => undefined,
            keepBaseline: () => {},
            agentsOn: () => 0,
            hereNow: () => false,
            lastHereAt: () => undefined,
          },
        }
      : {}),
    quota: { latest: () => snapshotOf(options.readings()) },
    flagshipAccountId: () => null,
    decisions: options.decisions ?? new DecisionStore(openInMemoryDatabase()),
    now: () => options.now ?? NOW,
    ...(listed
      ? {
          accountModels: () =>
            Object.entries(listed).map(([accountId, ids]) => ({
              accountId,
              models: ids.map((id) => ({ provider: CLAUDE, id })),
            })),
        }
      : {}),
    fable: options.holder,
    logins: {
      signedInAs: (accountId) => ACCOUNTS.find((account) => account.id === accountId)?.login,
      heldModelIds: () => [],
    },
  });
}

describe("the account pick keeps Fable on one Claude login", () => {
  it("binds Fable to the Fable login and a Sonnet build to the other, whatever has more room", async () => {
    let readings = [
      claudeReading("acct_plans", { weekly: 80, fable: 20 }),
      claudeReading("acct_builds", { weekly: 10, fable: 20 }),
    ];
    const selector = claudeSelector({ readings: () => readings, holder: () => PLANS });
    expect(await selector.selectForSpawn("task-plan", CLAUDE, { model: FABLE })).toBe("acct_plans");
    readings = [
      claudeReading("acct_plans", { weekly: 10, fable: 20 }),
      claudeReading("acct_builds", { weekly: 80, fable: 20 }),
    ];
    expect(await selector.selectForSpawn("task-build", CLAUDE, { model: SONNET })).toBe(
      "acct_builds",
    );
  });

  it("lets the Fable login build once its Fable allowance runs out, and keeps Fable waiting on it", async () => {
    const readings = [
      claudeReading("acct_plans", { weekly: 10, fable: 100 }),
      claudeReading("acct_builds", { weekly: 70, fable: 0 }),
    ];
    const selector = claudeSelector({ readings: () => readings, holder: () => PLANS });
    expect(await selector.selectForSpawn("task-build", CLAUDE, { model: SONNET })).toBe(
      "acct_plans",
    );
    expect(await selector.selectForSpawn("task-plan", CLAUDE, { model: FABLE })).toBeUndefined();
    // Routing reads the Fable login's own spent reading, so the task waits for its reset.
    expect(selector.crewAccount(CLAUDE, FABLE, undefined, "task-plan")).toBe("acct_plans");
    expect(selector.servesRules(CLAUDE, "task-plan", FABLE)).toBe(true);
  });

  it("keeps builds off the Fable login when the building login runs out while Fable has room", async () => {
    const selector = claudeSelector({
      readings: () => [
        claudeReading("acct_plans", { weekly: 10, fable: 10 }),
        claudeReading("acct_builds", { weekly: 100, fable: 10 }),
      ],
      holder: () => PLANS,
    });
    expect(await selector.selectForSpawn("task-build", CLAUDE, { model: SONNET })).toBeUndefined();
    // Running builds stay to wait for the building login's reset; Fable work there moves to the Fable login.
    expect(selector.runOutTarget(CLAUDE, "acct_builds", SONNET, null)).toBeUndefined();
    expect(selector.runOutTarget(CLAUDE, "acct_builds", FABLE, null)).toBe("acct_plans");
    // Routing ranks the spent building login, so a build waits for its allowance, not for a rule.
    expect(selector.crewAccount(CLAUDE, SONNET, undefined, "task-build")).toBe("acct_builds");
    expect(selector.servesRules(CLAUDE, "task-build", SONNET)).toBe(true);
    expect(selector.fableHolds(CLAUDE, "task-build", SONNET)).toBe(false);
  });

  it("binds a build to the building login before its first status check lists its models", async () => {
    const decisions = new DecisionStore(openInMemoryDatabase());
    const selector = claudeSelector({
      readings: () => [
        claudeReading("acct_plans", { weekly: 10, fable: 10 }),
        claudeReading("acct_builds", { weekly: 10, fable: 10 }),
      ],
      holder: () => PLANS,
      // Only the Fable login's sign-in has listed its models so far.
      listed: { acct_plans: [FABLE, SONNET] },
      decisions,
    });
    expect(await selector.selectForSpawn("task-build", CLAUDE, { model: SONNET })).toBe(
      "acct_builds",
    );
    expect(selector.servesRules(CLAUDE, "task-build", SONNET)).toBe(true);
    expect(selector.fableHolds(CLAUDE, "task-build", SONNET)).toBe(false);
    decisions.recordRouting({
      taskId: "task-build",
      provider: CLAUDE,
      model: SONNET,
      bucket: "low",
      rule: "default",
      served: "low",
      reasons: [],
    });
    expect(selector.ruleHold("task-build")).toBeUndefined();
  });

  it("holds a build the same way before and after the building login's status check lists its models", () => {
    const decisions = new DecisionStore(openInMemoryDatabase());
    // The building login serves only from 23:00 to 07:00, and hours rules read local time, so the
    // clock is noon where the test runs.
    const noon = new Date(2026, 11, 14, 12).getTime();
    const night: AccountUseWhen = {
      use: "rules",
      when: [{ k: "hours", from: 23, to: 7, days: "every" }],
    };
    decisions.recordRouting({
      taskId: "task-build",
      provider: CLAUDE,
      model: SONNET,
      bucket: "low",
      rule: "default",
      served: "low",
      reasons: [],
    });
    const holdWith = (listed: Record<string, string[]>) =>
      claudeSelector({
        readings: () => [
          claudeReading("acct_plans", { weekly: 10, fable: 10 }),
          claudeReading("acct_builds", { weekly: 10, fable: 10 }),
        ],
        holder: () => PLANS,
        listed,
        rules: { acct_builds: night },
        decisions,
        now: noon,
      }).ruleHold("task-build");
    // Its own Use when hours hold the building login too, so the Fable account is not alone in holding it.
    const before = holdWith({ acct_plans: [FABLE, SONNET] });
    expect(before).toBeDefined();
    expect(before?.fable).toBeUndefined();
    expect(holdWith({ acct_plans: [FABLE, SONNET], acct_builds: [FABLE, SONNET] })).toEqual(before);
  });

  it("keeps Fable off the building login while the Fable login cannot serve, so Fable work waits", () => {
    const decisions = new DecisionStore(openInMemoryDatabase());
    const selector = claudeSelector({
      readings: () => [
        claudeReading("acct_plans", { weekly: 10, fable: 10 }),
        claudeReading("acct_builds", { weekly: 10, fable: 10 }),
      ],
      holder: () => PLANS,
      connected: { acct_plans: false },
      decisions,
    });
    expect(selector.servesRules(CLAUDE, "task-plan", FABLE)).toBe(false);
    expect(selector.servesRules(CLAUDE, "task-build", SONNET)).toBe(true);
    // No Use when rule holds either account, so the wait names the Fable account.
    expect(selector.fableHolds(CLAUDE, "task-plan", FABLE)).toBe(true);
    expect(selector.fableHolds(CLAUDE, "task-build", SONNET)).toBe(false);
    decisions.recordRouting({
      taskId: "task-plan",
      provider: CLAUDE,
      model: FABLE,
      bucket: "high",
      rule: "default",
      served: "high",
      reasons: [],
    });
    expect(selector.ruleHold("task-plan")).toEqual({ fable: true });
  });

  it("says the Fable account holds work only it keeps from the one login that could take it", () => {
    const decisions = new DecisionStore(openInMemoryDatabase());
    let connected: Record<string, boolean> = { acct_plans: false };
    // The one model the task's level places, as when Settings puts Fable on planning and Sonnet on builds.
    let placed = FABLE;
    const selector = () =>
      claudeSelector({
        readings: () => [
          claudeReading("acct_plans", { weekly: 10, fable: 10 }),
          claudeReading("acct_builds", { weekly: 10, fable: 10 }),
        ],
        holder: () => PLANS,
        connected,
        decisions,
      });
    const router = new Router({
      decisions,
      settings: new SettingsStore(openInMemoryDatabase()),
      quota: {
        latest: () => undefined,
        latestModels: () => ({
          generatedAt: "now",
          models: [
            { provider: "claude", id: placed, label: placed, effectivePercentRemaining: 90 },
          ],
        }),
      } as unknown as QuotaService,
      availableModels: () => [{ provider: CLAUDE, id: placed }],
      servesRules: (provider, taskId, modelId, at) =>
        selector().servesRules(provider, taskId, modelId, at),
      fableHolds: (provider, taskId, modelId, at) =>
        selector().fableHolds(provider, taskId, modelId, at),
      ruleWaitUntil: (taskId) => selector().ruleWaitUntil(taskId),
    });
    const waitFor = (taskId: string) => {
      const { result } = router.preview(
        "the work",
        { kind: "unclear", kind_source: "none" },
        { taskId, placed: { work: [], samples: [], charges: {} } },
      );
      const core = { options: { repos: { projectOf: () => undefined } } } as never;
      return { result, wait: limitWaitFor(core, { repoId: null, projectId: "home" }, result, NOW) };
    };
    const FABLE_WAIT =
      "Waiting: the Fable account keeps Fable on one Claude account and every other model on the others, and none it allows can run this now. It starts by itself once one can.";
    // The Fable login is signed out: Fable work waits rather than run on the building login.
    const plan = waitFor("task-plan");
    expect(plan.result.choice).toBeUndefined();
    expect(plan.result.useWhenCause).toBe("fable");
    expect(plan.wait?.words).toBe(FABLE_WAIT);
    // The building login is signed out while the Fable login's Fable has room: builds wait.
    connected = { acct_builds: false };
    placed = SONNET;
    const build = waitFor("task-build");
    expect(build.result.choice).toBeUndefined();
    expect(build.wait?.words).toBe(FABLE_WAIT);
    connected = {};
    expect(waitFor("task-build").result.choice).toEqual({ provider: CLAUDE, id: SONNET });
  });

  it("lets a running Fable conversation go from its login once Fable moves", () => {
    const decisions = new DecisionStore(openInMemoryDatabase());
    let holder = PLANS;
    const selector = claudeSelector({
      readings: () => [],
      holder: () => holder,
      decisions,
    });
    decisions.recordRouting({
      taskId: "task-plan",
      provider: CLAUDE,
      model: FABLE,
      bucket: "high",
      rule: "default",
      served: "high",
      reasons: [],
    });
    expect(selector.fableAllowsTask("acct_plans", "task-plan")).toBe(true);
    const before = selector.servingState();
    holder = BUILDS;
    expect(selector.fableAllowsTask("acct_plans", "task-plan")).toBe(false);
    expect(selector.fableAllowsTask("acct_builds", "task-plan")).toBe(true);
    // A task waiting on the rule tries again once Fable moves.
    expect(selector.servingState()).not.toBe(before);
  });

  it("serves every model on every Claude account while the rule is off", async () => {
    let readings = [
      claudeReading("acct_plans", { weekly: 10, fable: 20 }),
      claudeReading("acct_builds", { weekly: 80, fable: 20 }),
    ];
    const selector = claudeSelector({ readings: () => readings, holder: () => undefined });
    expect(await selector.selectForSpawn("task-build", CLAUDE, { model: SONNET })).toBe(
      "acct_plans",
    );
    readings = [
      claudeReading("acct_plans", { weekly: 80, fable: 20 }),
      claudeReading("acct_builds", { weekly: 10, fable: 20 }),
    ];
    expect(await selector.selectForSpawn("task-plan", CLAUDE, { model: FABLE })).toBe(
      "acct_builds",
    );
  });

  it("never narrows the first mate's own work", () => {
    const selector = claudeSelector({ readings: () => [], holder: () => PLANS });
    expect(selector.fableAllows("acct_builds", CLAUDE, FABLE, { kind: "firstmate" })).toBe(true);
    expect(selector.fableAllows("acct_builds", CLAUDE, FABLE)).toBe(false);
  });
});

function claudeAccount(id: string, extra: Partial<AccountView>): AccountView {
  return {
    id,
    providerId: CLAUDE,
    kind: "subscription_oauth",
    label: id,
    enabled: true,
    connected: true,
    pinned: false,
    createdAt: 1,
    ...extra,
  };
}

function signedIn(id: string, login: string): ComputerSignIns {
  return {
    providers: [],
    accounts: [claudeAccount(id, { identity: login })],
    quota: snapshotOf([claudeReading(id, { weekly: 20, fable: 20 })]),
  };
}

describe("a computer that runs work keeps to the Fable login", () => {
  it("offers Fable only where the Fable login is signed in, and Sonnet only elsewhere", () => {
    const said: Record<string, ComputerSignIns> = {
      studio: signedIn("acct_studio", PLANS),
      mini: signedIn("acct_mini", BUILDS),
    };
    const decisions = { recordAccount: () => 0, latestRouting: () => undefined };
    const selectors = new AccountSelectors({
      home: claudeSelector({ readings: () => [], holder: () => PLANS }),
      said: (deviceId) => said[deviceId] ?? null,
      projectOf: () => null,
      decisions,
      marks: new SelectionMarks(() => NOW),
      now: () => NOW,
      fable: () => PLANS,
    });
    const catalog = [
      { provider: CLAUDE, id: FABLE, name: "Claude Fable 5.2" },
      { provider: CLAUDE, id: SONNET, name: "Claude Sonnet 5.5" },
    ];
    const offered = (deviceId: string) =>
      computerPool(
        deviceId,
        said[deviceId],
        catalog,
        NOW,
        choiceThere(selectors.at(deviceId), said[deviceId]),
      ).available.map((model) => model.id);
    expect(offered("studio")).toEqual([FABLE]);
    expect(offered("mini")).toEqual([SONNET]);
    // What the rule alone keeps from a task there, so its wait names the Fable account.
    const kept = (deviceId: string) => {
      const poolOf = (choice: PoolChoice) =>
        computerPool(deviceId, said[deviceId], catalog, NOW, choice);
      const selector = selectors.at(deviceId);
      const pool = poolOf(choiceThere(selector, said[deviceId]));
      return limitsThere(selector, "task-plan", pool?.available ?? [], poolOf);
    };
    expect(kept("mini")).toEqual({
      ruledOut: [expect.objectContaining({ id: FABLE })],
      fableRuled: [expect.objectContaining({ id: FABLE })],
    });
    expect(kept("studio")).toEqual({
      ruledOut: [expect.objectContaining({ id: SONNET })],
      fableRuled: [expect.objectContaining({ id: SONNET })],
    });
  });
});

describe("the weekly swap at the home", () => {
  it("chooses the login with the most Fable left, swaps it after a week and says so", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    const notes: Said[] = [];
    let now = NOW;
    const fable = createFableAccount({
      settings,
      home: {
        list: () => [{ id: "acct_plans", providerId: CLAUDE, label: "Personal", enabled: true }],
        signedInAs: () => PLANS,
        readings: () => [claudeReading("acct_plans", { weekly: 30, fable: 70 })],
      },
      computers: () => [
        {
          signIns: {
            providers: [],
            accounts: [
              claudeAccount("acct_mini", { identity: "Builds@Example.com" }),
              claudeAccount("acct_mini_plans", { identity: PLANS }),
            ],
            quota: snapshotOf([claudeReading("acct_mini", { weekly: 20, fable: 10 })]),
          },
        },
      ],
      now: () => now,
      note: (fact) => notes.push(fact),
    });
    expect(fable.logins()).toEqual([BUILDS, PLANS]);
    expect(fable.holder()).toBeUndefined();

    fable.tick();
    expect(fable.holder()).toBe(BUILDS);
    expect(notes).toEqual([said("feedFableChosen", { account: BUILDS })]);

    now = NOW + WEEK - 60_000;
    fable.tick();
    expect(fable.holder()).toBe(BUILDS);

    now = NOW + WEEK;
    fable.tick();
    expect(fable.holder()).toBe(PLANS);
    expect(notes.at(-1)).toEqual(said("feedFableSwapped", { account: PLANS, previous: BUILDS }));
    expect(settings.fableAccount()).toEqual({ on: true, login: PLANS, since: NOW + WEEK });

    // Two whole weeks with two logins bring Fable back to the login that holds it: nothing moved to say.
    const notesBefore = notes.length;
    now = NOW + 3 * WEEK;
    fable.tick();
    expect(fable.holder()).toBe(PLANS);
    expect(settings.fableAccount()).toEqual({ on: true, login: PLANS, since: NOW + 3 * WEEK });
    expect(notes).toHaveLength(notesBefore);
  });

  it("works the holder out at each clock step and keeps it for the picks between them", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    let listed = ACCOUNTS;
    let reads = 0;
    const fable = createFableAccount({
      settings,
      home: {
        list: () => {
          reads += 1;
          return listed.map((account) => ({
            id: account.id,
            providerId: CLAUDE,
            label: account.login,
            enabled: true,
          }));
        },
        signedInAs: (accountId) => ACCOUNTS.find((account) => account.id === accountId)?.login,
        readings: () => [],
      },
      computers: () => [],
      now: () => NOW,
      note: () => {},
    });
    fable.change({ login: PLANS });
    const before = reads;
    for (let pick = 0; pick < 50; pick += 1) expect(fable.holder()).toBe(PLANS);
    expect(reads).toBe(before);
    // The Fable login signs out: the rule lets go at the next step, never on a pick's read.
    listed = ACCOUNTS.filter((account) => account.login === BUILDS);
    expect(fable.holder()).toBe(PLANS);
    fable.tick();
    expect(fable.holder()).toBeUndefined();
  });

  it("refuses a login no Claude account is signed in as, and the switch keeps the chosen login", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    const fable = createFableAccount({
      settings,
      home: {
        list: () => [
          { id: "acct_plans", providerId: CLAUDE, label: PLANS, enabled: true },
          { id: "acct_builds", providerId: CLAUDE, label: BUILDS, enabled: true },
        ],
        signedInAs: (accountId) => (accountId === "acct_plans" ? PLANS : BUILDS),
        readings: () => [],
      },
      computers: () => [],
      now: () => NOW,
      note: () => {},
    });
    expect(fable.change({ login: PLANS }).holder).toBe(PLANS);
    expect(() => fable.change({ login: "someone@example.com" })).toThrow(
      `No Claude account is signed in as someone@example.com. The logins there are: ${BUILDS}, ${PLANS}.`,
    );
    expect(fable.change({ on: false })).toEqual({ ok: true, on: false, logins: [BUILDS, PLANS] });
    expect(fable.change({ on: true }).holder).toBe(PLANS);
    expect(fable.change({ swap: true }).holder).toBe(BUILDS);
  });
});

// Intent: the captain's ask (FORK-918) for a Fable account behind a setting that is on by
// default, which the first mate sets through its action line as Settings does.
describe("the first mate's fable-account action", () => {
  const line = ACTIONS["fable-account"];

  it("asks for the change it names and says the rule the answer gives back", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    const fable = createFableAccount({
      settings,
      home: {
        list: () => [
          { id: "acct_plans", providerId: CLAUDE, label: PLANS, enabled: true },
          { id: "acct_builds", providerId: CLAUDE, label: BUILDS, enabled: true },
        ],
        signedInAs: (accountId) => (accountId === "acct_plans" ? PLANS : BUILDS),
        readings: () => [],
      },
      computers: () => [],
      now: () => NOW,
      note: () => {},
    });
    const act = (value: object) => {
      const parsed = line.value.parse(value) as Record<string, unknown>;
      const request = line.toRequest(parsed, fable.view(), (path) => path);
      const [change] = request as [Parameters<typeof fable.change>[0]];
      return line.done(line.trailOf?.(request, fable.change(change), undefined) ?? {});
    };
    expect(line.readValue(fable.view())).toEqual({ on: true, logins: [BUILDS, PLANS] });
    expect(act({ change: { on: false } })).toBe("the Fable account is off");
    expect(settings.fableAccount()).toEqual({ on: false });
    expect(act({ change: { on: true } })).toBe(`${BUILDS} holds Fable`);
    expect(act({ change: { login: PLANS } })).toBe(`${PLANS} holds Fable`);
    expect(line.readValue(fable.view())).toEqual({
      on: true,
      holder: PLANS,
      nextSwapAt: NOW + WEEK,
      logins: [BUILDS, PLANS],
    });
    expect(() => line.value.parse({ change: { login: "" } })).toThrow();
  });
});
