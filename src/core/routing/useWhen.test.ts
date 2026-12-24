import type { AccountUseWhen, StretchBaseline } from "@shared/accountUseWhen";
import { ANTIGRAVITY_PROVIDER_ID } from "@shared/antigravity";
import type { QuotaSnapshotView } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { type AccountPool, AccountSelector, type UseWhenSource } from "./accountRouter";
import { accountUseWhenSource } from "./accountUseWhenSource";
import type { PlacedWorkScores } from "./placedWork";
import { endPreferences } from "./preferEnds";

/** FORK-223 part rules-engine: the captain's Use when rules are read by the one account pick. */

const PROVIDER = "openai-codex";
// Wednesday 2026-08-19, local time: the rules read the first mate's computer's clock.
const at = (hour: number, minute = 0, day = 19) => new Date(2026, 7, day, hour, minute).getTime();

function reading(rows: Record<string, number | undefined>): QuotaSnapshotView {
  return {
    generatedAt: "2026-08-19T12:00:00Z",
    fetchedAt: Date.parse("2026-08-19T12:00:00Z"),
    providers: Object.entries(rows).map(([accountId, percent]) => ({
      provider: "codex",
      label: "Codex",
      accountId,
      accountLabel: accountId,
      status: "ok" as const,
      stale: false,
      windows:
        percent === undefined
          ? []
          : [{ id: "weekly", label: "weekly", percentRemaining: percent, windowSeconds: 604800 }],
    })),
  };
}

/** The routing row of task t1, whose newest names the provider and model a reopen picks for. */
function routedOnCodex(db: ReturnType<typeof openInMemoryDatabase>) {
  new DecisionStore(db).recordRouting({
    taskId: "t1",
    provider: PROVIDER,
    model: "gpt-6",
    bucket: "standard",
    rule: "R1",
    served: "standard",
    reasons: [],
  });
}

function setup(options: {
  accounts: string[];
  rules?: Record<string, AccountUseWhen>;
  percent?: Record<string, number | undefined>;
  now: () => number;
  pinned?: string;
  preferEnds?: Record<string, number>;
  flagship?: string;
  /** The tasks the record holds on accounts, by account key, that count toward an agent cap. */
  tasks?: { id: string; key: string }[];
  /** Each account's provider; every account is the default one otherwise. */
  providers?: Record<string, string>;
  here?: { now: boolean; last?: number };
  /** Called on each count of an account's agents, which reads every active task. */
  onAgentsRead?: () => void;
}) {
  const baselines: Record<string, StretchBaseline> = {};
  const source: UseWhenSource = {
    rule: (key) => options.rules?.[key],
    preferEnd: (key) => options.preferEnds?.[key],
    baseline: (key) => baselines[key],
    keepBaseline: (key, baseline) => {
      baselines[key] = baseline;
    },
    agentsOn: (key, except) => {
      options.onAgentsRead?.();
      return (options.tasks ?? []).filter((task) => task.key === key && task.id !== except).length;
    },
    hereNow: () => options.here?.now ?? false,
    lastHereAt: () => options.here?.last,
  };
  const pool: AccountPool = {
    list: (providerId) =>
      options.accounts
        .map((id) => ({
          id,
          providerId: options.providers?.[id] ?? PROVIDER,
          label: id,
          enabled: true,
        }))
        .filter((account) => providerId === undefined || account.providerId === providerId),
    pinnedAccount: (providerId) =>
      options.pinned && (options.providers?.[options.pinned] ?? PROVIDER) === providerId
        ? options.pinned
        : undefined,
    connectedSync: () => true,
    withheldReason: () => undefined,
    markSelected: () => {},
  };
  const db = openInMemoryDatabase();
  const placedWork = {
    score: () => undefined,
    prepare: async (rows: unknown[]) => ({
      work: [],
      samples: [],
      readings: rows,
    }),
  } as unknown as PlacedWorkScores;
  const selector = new AccountSelector({
    pool,
    useWhen: source,
    placedWork,
    quota: {
      latest: () =>
        reading(
          options.percent ?? Object.fromEntries(options.accounts.map((id) => [id, 80] as const)),
        ),
    },
    flagshipAccountId: () => options.flagship ?? null,
    decisions: new DecisionStore(db),
    now: options.now,
  });
  return { selector, db, baselines };
}

const spare: AccountUseWhen = {
  use: "rules",
  when: [{ k: "hours", from: 23, to: 7, days: "every" }],
};

describe("Use when in the account pick", () => {
  it("skips an account outside its hours and picks it inside them", async () => {
    let now = at(14);
    const { selector } = setup({
      accounts: ["work", "spare"],
      rules: { spare },
      // Spare has the roomier reading, so only its rule keeps it out at 2 PM.
      percent: { work: 30, spare: 90 },
      now: () => now,
    });
    expect(await selector.selectForSpawn("t1", PROVIDER, { model: "gpt-6" })).toBe("work");
    now = at(23, 30);
    expect(await selector.selectForSpawn("t2", PROVIDER, { model: "gpt-6" })).toBe("spare");
  });

  it("records which rule skipped each account", async () => {
    const { selector, db } = setup({
      accounts: ["work", "spare"],
      rules: { spare },
      now: () => at(14),
    });
    await selector.selectForSpawn("t1", PROVIDER, { model: "gpt-6" });
    const row = db
      .prepare(
        "SELECT reasons_json, facts_json FROM decisions WHERE kind = 'account' AND task_id = ?",
      )
      .get("t1") as { reasons_json: string; facts_json: string };
    expect(JSON.parse(row.reasons_json)).toContain(
      "skipped spare: its Use when rule (hours 23:00-7:00 every)",
    );
    const statuses = (
      JSON.parse(row.facts_json) as { candidates: { accountId: string; status: string }[] }
    ).candidates;
    expect(statuses).toContainEqual(
      expect.objectContaining({
        accountId: "spare",
        status: "skipped: use when (hours 23:00-7:00 every)",
      }),
    );
  });

  it("serves an Only when I say account only while it is the live Prefer, and not after its end", async () => {
    const say: AccountUseWhen = { use: "say", when: [] };
    let now = at(14);
    const base = {
      accounts: ["work", "personal"],
      rules: { personal: say },
      percent: { work: 20, personal: 95 },
      pinned: "personal",
    };
    const live = setup({ ...base, now: () => now, preferEnds: { personal: at(15) } });
    expect(await live.selector.selectForSpawn("t1", PROVIDER, { model: "gpt-6" })).toBe("personal");
    now = at(15, 30);
    expect(await live.selector.selectForSpawn("t2", PROVIDER, { model: "gpt-6" })).toBe("work");
    const unpreferred = setup({ ...base, pinned: undefined, now: () => at(14) });
    expect(await unpreferred.selector.selectForSpawn("t3", PROVIDER, { model: "gpt-6" })).toBe(
      "work",
    );
  });

  it("lets a Prefer pass its account's hours but never its agent cap", async () => {
    const capped: AccountUseWhen = {
      use: "rules",
      when: [
        { k: "hours", from: 23, to: 7, days: "every" },
        { k: "agents", max: 1 },
      ],
    };
    const idle = setup({
      accounts: ["work", "spare"],
      rules: { spare: capped },
      percent: { work: 30, spare: 90 },
      pinned: "spare",
      now: () => at(14),
    });
    expect(await idle.selector.selectForSpawn("t1", PROVIDER, { model: "gpt-6" })).toBe("spare");
    const full = setup({
      accounts: ["work", "spare"],
      rules: { spare: capped },
      percent: { work: 30, spare: 90 },
      pinned: "spare",
      tasks: [{ id: "other", key: "spare" }],
      now: () => at(14),
    });
    expect(await full.selector.selectForSpawn("t2", PROVIDER, { model: "gpt-6" })).toBe("work");
  });

  it("counts agents working on the account on every computer, and not a task's own slot", async () => {
    const cap: AccountUseWhen = { use: "rules", when: [{ k: "agents", max: 2 }] };
    const { selector } = setup({
      accounts: ["a", "b"],
      rules: { a: cap },
      percent: { a: 90, b: 20 },
      // The record lists only tasks that hold a slot: finished and captain-waiting ones are not in it.
      tasks: [
        { id: "t-self", key: "a" },
        { id: "t-other", key: "a" },
        { id: "t-b", key: "b" },
      ],
      now: () => at(14),
    });
    // A new task sees both running tasks: 2 of 2, full. t-self sees only t-other: 1 of 2.
    expect(selector.ruleAllows("a", "t-new")).toBe(false);
    expect(selector.ruleAllows("a", "t-self")).toBe(true);
  });

  // FORK-223 part rules-settings: a row's tag, agents count and Why read this.
  it("states what holds each account and how many agents work on it, counting each account's agents once", () => {
    const night: AccountUseWhen = {
      use: "rules",
      when: [
        { k: "hours", from: 23, to: 7, days: "every" },
        { k: "agents", max: 1 },
      ],
    };
    let counts = 0;
    const { selector } = setup({
      accounts: ["work", "spare", "busy"],
      rules: { spare: night, busy: { use: "rules", when: [{ k: "agents", max: 1 }] } },
      tasks: [{ id: "t1", key: "busy" }],
      pinned: "busy",
      now: () => at(14),
      onAgentsRead: () => {
        counts += 1;
      },
    });
    const states = selector.ruleStates();
    expect(states.work).toEqual({ ok: true, agents: 0, preferred: false });
    expect(states.spare).toMatchObject({ ok: false, by: { k: "hours" }, agents: 0 });
    expect(states.spare?.until).toBe(at(23));
    // A preference never passes the agent cap, so the preferred full account is held and says so.
    expect(states.busy).toMatchObject({
      ok: false,
      by: { k: "agents", max: 1 },
      agents: 1,
      preferred: true,
    });
    expect(counts).toBe(3);
  });

  it("skips a share condition with no reading, and says so", async () => {
    const keep: AccountUseWhen = { use: "rules", when: [{ k: "keep", pct: 40 }] };
    const { selector } = setup({
      accounts: ["work", "spare"],
      rules: { spare: keep },
      percent: { work: 20, spare: undefined },
      now: () => at(14),
    });
    expect(selector.ruleVerdict("spare", { kind: "crew" })).toEqual({
      ok: false,
      why: "keep 40% left: no reading",
      by: { k: "keep", pct: 40 },
      noReading: true,
    });
    expect(await selector.selectForSpawn("t1", PROVIDER, { model: "gpt-6" })).toBe("work");
  });

  it("keeps an account only while more than N percent of its longest window is left", () => {
    const keep: AccountUseWhen = { use: "rules", when: [{ k: "keep", pct: 40 }] };
    for (const [percent, ok] of [
      [41, true],
      [40, false],
    ] as const) {
      const { selector } = setup({
        accounts: ["spare"],
        rules: { spare: keep },
        percent: { spare: percent },
        now: () => at(14),
      });
      expect(selector.ruleVerdict("spare", { kind: "crew" }).ok).toBe(ok);
    }
  });

  it("counts a stretch's points from its first reading and stops at N", () => {
    const rule: AccountUseWhen = {
      use: "rules",
      when: [
        { k: "hours", from: 23, to: 7, days: "every" },
        { k: "stretch", points: 10 },
      ],
    };
    let percent = 80;
    let now = at(23, 30);
    const baselines: Record<string, StretchBaseline> = {};
    // The reading moves through the stretch, so this selector reads a mutable one.
    const mutable = new AccountSelector({
      pool: {
        list: () => [{ id: "spare", providerId: PROVIDER, label: "spare", enabled: true }],
        pinnedAccount: () => undefined,
        connectedSync: () => true,
        withheldReason: () => undefined,
        markSelected: () => {},
      },
      useWhen: {
        rule: () => rule,
        preferEnd: () => undefined,
        baseline: (key) => baselines[key],
        keepBaseline: (key, baseline) => {
          baselines[key] = baseline;
        },
        agentsOn: () => 0,
        hereNow: () => false,
        lastHereAt: () => undefined,
      },
      quota: { latest: () => reading({ spare: percent }) },
      flagshipAccountId: () => null,
      decisions: new DecisionStore(openInMemoryDatabase()),
      now: () => now,
    });
    expect(mutable.ruleVerdict("spare", { kind: "crew" }).ok).toBe(true);
    percent = 75;
    now = at(23, 59);
    expect(mutable.ruleVerdict("spare", { kind: "crew" }).ok).toBe(true);
    percent = 70;
    now = at(1, 0, 20);
    const verdict = mutable.ruleVerdict("spare", { kind: "crew" });
    expect(verdict).toMatchObject({ ok: false, why: "10% used this stretch, at most 10" });
    // The stretch belongs to the day it started: a new one opens at 11 PM the next evening.
    expect(verdict.ok === false && verdict.until).toBe(at(23, 0, 20));
  });

  it("leaves the first mate's own account to the captain's pick, and reads a sibling by the rules", async () => {
    const crewOnly: AccountUseWhen = { use: "rules", when: [{ k: "only", who: "crew" }] };
    const { selector } = setup({
      accounts: ["seat", "sibling"],
      rules: { seat: crewOnly, sibling: crewOnly },
      flagship: "seat",
      now: () => at(14),
    });
    // No task: the first mate's work. Its own seat is the captain's pick; a sibling reads the rule.
    expect(selector.ruleVerdict("seat", { kind: "firstmate" }).ok).toBe(true);
    expect(selector.ruleVerdict("sibling", { kind: "firstmate" })).toEqual({
      ok: false,
      why: "only crew work",
      by: { k: "only", who: "crew" },
    });
    expect(selector.ruleVerdict("sibling", { kind: "crew" }).ok).toBe(true);
  });

  it("reads nobody-here against the last time someone was at a computer", () => {
    const away: AccountUseWhen = { use: "rules", when: [{ k: "away", minutes: 30 }] };
    const base = { accounts: ["a"], rules: { a: away }, now: () => at(14) };
    expect(
      setup({ ...base, here: { now: true } }).selector.ruleVerdict("a", { kind: "crew" }).ok,
    ).toBe(false);
    expect(
      setup({ ...base, here: { now: false, last: at(13, 50) } }).selector.ruleVerdict("a", {
        kind: "crew",
      }),
    ).toEqual({
      ok: false,
      why: "nobody here for 30 minutes",
      by: { k: "away", minutes: 30 },
      until: at(14, 20),
    });
    expect(
      setup({ ...base, here: { now: false, last: at(13, 0) } }).selector.ruleVerdict("a", {
        kind: "crew",
      }).ok,
    ).toBe(true);
  });

  it("offers no model of an account its rules skip, and names when its rules next allow it", () => {
    const { selector } = setup({
      accounts: ["spare"],
      rules: { spare },
      now: () => at(14),
    });
    expect(selector.offers("spare", "t1")).toBe(false);
    expect(selector.servesRules(PROVIDER, "t1", "gpt-6")).toBe(false);
    expect(selector.ruleWaitUntil("t1")).toBe(at(23, 0));
  });

  it("changes its serving state when the rules open, with no new reading", () => {
    let now = at(22, 59);
    const { selector } = setup({ accounts: ["spare"], rules: { spare }, now: () => now });
    const before = selector.servingState();
    now = at(23, 1);
    expect(selector.servingState()).not.toBe(before);
  });

  it("keeps a running task bound when its account's rules stop allowing new work only by the cap", async () => {
    const cap: AccountUseWhen = { use: "rules", when: [{ k: "agents", max: 1 }] };
    const { selector } = setup({
      accounts: ["a", "b"],
      rules: { a: cap },
      percent: { a: 90, b: 20 },
      tasks: [{ id: "t-self", key: "a" }],
      now: () => at(14),
    });
    const resumed = await selector.reselectForResume("t-self", "a", {
      provider: PROVIDER,
      id: "gpt-6",
    });
    expect(resumed.changed).toBe(false);
    expect(resumed.accountId).toBe("a");
    // Another task finds it full.
    const other = await selector.pickForSpawn("t-new", PROVIDER, { model: "gpt-6" });
    expect(other.accountId).toBe("b");
  });

  it("reads a pool's or wait's check with no task as crew work, so Only crew work serves it (placement and quota-gate calls)", () => {
    const crewOnly: AccountUseWhen = { use: "rules", when: [{ k: "only", who: "crew" }] };
    const firstmateOnly: AccountUseWhen = { use: "rules", when: [{ k: "only", who: "firstmate" }] };
    const { selector } = setup({
      accounts: ["crew-only", "fm-only"],
      rules: { "crew-only": crewOnly, "fm-only": firstmateOnly },
      now: () => at(14),
    });
    expect(selector.offers("crew-only")).toBe(true);
    expect(selector.offers("fm-only")).toBe(false);
    expect(selector.ruleAllows("crew-only")).toBe(true);
    expect(selector.ruleAllows("fm-only")).toBe(false);
  });

  it("does not take a one-active provider's active account for a preference", () => {
    const say: AccountUseWhen = { use: "say", when: [] };
    const { selector } = setup({
      accounts: ["active"],
      providers: { active: ANTIGRAVITY_PROVIDER_ID },
      rules: { active: say },
      pinned: "active",
      now: () => at(14),
    });
    expect(selector.ruleVerdict("active", { kind: "crew" })).toEqual({
      ok: false,
      why: "only when you say",
      by: "say",
    });
  });

  it("says where a Prefer's end stands: live before it, ended after it, and unknown for a computer that has not reported", () => {
    let now = at(14);
    const { selector } = setup({
      accounts: ["spare"],
      pinned: "spare",
      preferEnds: { spare: at(15) },
      rules: { spare: { use: "say", when: [] } },
      now: () => now,
    });
    expect(selector.preferEndState("spare")).toEqual({ state: "live" });
    now = at(15, 1);
    expect(selector.preferEndState("spare")).toEqual({ state: "ended", providerId: PROVIDER });
    expect(selector.preferEndState("other")).toEqual({ state: "unknown" });
  });

  it("clears an ended Prefer only once its pin is gone, tries an unreported computer again and goes on past a failing one", async () => {
    const states: Record<string, ReturnType<AccountSelector["preferEndState"]>> = {
      a: { state: "ended", providerId: PROVIDER },
      b: { state: "unknown" },
      c: { state: "ended", providerId: PROVIDER },
      d: { state: "unpinned" },
      e: { state: "live" },
    };
    const unpinned: string[] = [];
    const forgotten: string[] = [];
    await endPreferences({
      ends: { a: 1, b: 1, c: 1, d: 1, e: 1, later: 99 },
      now: 10,
      stateOf: (key) => states[key] ?? { state: "live" },
      unpin: async (key) => {
        if (key === "a") throw new Error("computer out of reach");
        unpinned.push(key);
      },
      forget: (key) => forgotten.push(key),
    });
    expect(unpinned).toEqual(["c"]);
    expect(forgotten).toEqual(["c", "d"]);
  });

  it("holds a reopen only by the task's own provider's accounts", async () => {
    const closed: AccountUseWhen = {
      use: "rules",
      when: [{ k: "hours", from: 23, to: 7, days: "every" }],
    };
    const { selector, db } = setup({
      accounts: ["codex-a", "other-b"],
      providers: { "other-b": "anthropic" },
      rules: { "codex-a": closed },
      now: () => at(14),
    });
    routedOnCodex(db);
    // The other provider's account is allowed, but it is not the task's provider.
    expect(selector.ruleHold("t1")).toEqual({ until: at(23, 0) });
    expect(selector.ruleHold(undefined)).toBeUndefined();
  });

  it("makes a reopen whose accounts every rule skips leave out, so it waits", async () => {
    const { selector } = setup({
      accounts: ["spare"],
      rules: { spare },
      now: () => at(14),
    });
    const resumed = await selector.reselectForResume("t1", "spare", {
      provider: PROVIDER,
      id: "gpt-6",
    });
    expect(resumed.leftOut).toBe(true);
    expect(resumed.held).toEqual({ until: at(23, 0) });
    expect(resumed.accountId).toBeUndefined();
  });

  // FORK-1722: tasks reopened each minute while one account was Only when I say and the rest were spent.
  it("makes a reopen wait when a rule skips one account and every other is spent, and names both", async () => {
    const percent: Record<string, number> = { mine: 60, "spent-a": 0, "spent-b": 0 };
    const { selector, db } = setup({
      accounts: ["mine", "spent-a", "spent-b"],
      rules: { mine: { use: "say", when: [] } },
      percent,
      now: () => at(14),
    });
    routedOnCodex(db);
    const model = { provider: PROVIDER, id: "gpt-6" };
    const held = await selector.reselectForResume("t1", "mine", model);
    expect(held.accountId).toBeUndefined();
    expect(held.leftOut).toBe(true);
    expect(held.held).toEqual({ spent: true });
    expect(selector.ruleHold("t1")).toEqual({ spent: true });
    // Its own account is gone: the ruled-out one still never serves it.
    expect((await selector.reselectForResume("t1", "removed", model)).leftOut).toBe(true);
    // One allowance resets: the reopen goes there and no rule holds the task.
    percent["spent-b"] = 100;
    const moved = await selector.reselectForResume("t1", "mine", model);
    expect(moved.accountId).toBe("spent-b");
    expect(moved.leftOut).toBeUndefined();
    expect(selector.ruleHold("t1")).toBeUndefined();
  });

  // A conversation a rested builder kept reopens on its own level's model, never on the later row's.
  it("reads a waiting reopen's hold for the model it reopens on, not the newest routed one", async () => {
    const { selector, db } = setup({
      accounts: ["mine", "spent", "elsewhere"],
      providers: { elsewhere: "anthropic" },
      rules: { mine: { use: "say", when: [] } },
      percent: { mine: 60, spent: 0, elsewhere: 90 },
      now: () => at(14),
    });
    routedOnCodex(db);
    new DecisionStore(db).recordRouting({
      taskId: "t1",
      provider: "anthropic",
      model: "claude-later",
      bucket: "standard",
      rule: "R6",
      served: "standard",
      reasons: [],
    });
    const model = { provider: PROVIDER, id: "gpt-6" };
    const resumed = await selector.reselectForResume("t1", "mine", model);
    expect(resumed).toMatchObject({ leftOut: true, held: { spent: true } });
    expect(selector.ruleHold("t1", model)).toEqual({ spent: true });
    expect(selector.ruleHold("t1")).toBeUndefined();
  });

  it("makes no reopen wait for a rule when every account is spent and no rule skips one", async () => {
    const { selector, db } = setup({
      accounts: ["spent-a", "spent-b"],
      percent: { "spent-a": 0, "spent-b": 0 },
      now: () => at(14),
    });
    routedOnCodex(db);
    const model = { provider: PROVIDER, id: "gpt-6" };
    expect((await selector.reselectForResume("t1", "removed", model)).leftOut).toBeUndefined();
    expect(await selector.reselectForResume("t1", "spent-a", model)).toEqual({
      accountId: "spent-a",
      changed: false,
    });
    expect(selector.ruleHold("t1")).toBeUndefined();
  });

  it("runs from the start hour for 24 hours when the hours start and end alike", () => {
    const day: AccountUseWhen = {
      use: "rules",
      when: [{ k: "hours", from: 9, to: 9, days: "every" }],
    };
    const check = (h: number, m = 0) =>
      setup({ accounts: ["a"], rules: { a: day }, now: () => at(h, m) }).selector.ruleVerdict("a", {
        kind: "crew",
      }).ok;
    expect(check(10)).toBe(true);
    expect(check(23, 30)).toBe(true);
    expect(check(3)).toBe(true);
    expect(check(8, 59)).toBe(true);
  });

  it("rests a keep condition until the longest window resets", () => {
    const keep: AccountUseWhen = { use: "rules", when: [{ k: "keep", pct: 40 }] };
    const resets = at(20);
    const selector = new AccountSelector({
      pool: {
        list: () => [{ id: "a", providerId: PROVIDER, label: "a", enabled: true }],
        pinnedAccount: () => undefined,
        connectedSync: () => true,
        withheldReason: () => undefined,
        markSelected: () => {},
      },
      useWhen: {
        rule: () => keep,
        preferEnd: () => undefined,
        baseline: () => undefined,
        keepBaseline: () => {},
        agentsOn: () => 0,
        hereNow: () => false,
        lastHereAt: () => undefined,
      },
      quota: {
        latest: () => ({
          ...reading({ a: 10 }),
          providers: [
            {
              ...(reading({ a: 10 }).providers[0] as QuotaSnapshotView["providers"][number]),
              windows: [
                {
                  id: "weekly",
                  label: "weekly",
                  percentRemaining: 10,
                  windowSeconds: 604800,
                  resetsAtMs: resets,
                },
              ],
            },
          ],
        }),
      },
      flagshipAccountId: () => null,
      decisions: new DecisionStore(openInMemoryDatabase()),
      now: () => at(14),
    });
    expect(selector.ruleVerdict("a", { kind: "crew" })).toEqual({
      ok: false,
      why: "keep 40% left",
      by: { k: "keep", pct: 40 },
      until: resets,
    });
  });

  it("holds the agent cap from the task record while the placed-work list comes back empty, as the record process answers", async () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    settings.setAccountUseWhen("a", { use: "rules", when: [{ k: "agents", max: 1 }] });
    const record = [{ id: "t-run", accountId: "a", deviceId: null, delivery: undefined }] as never;
    const selector = new AccountSelector({
      pool: {
        list: () =>
          ["a", "b"].map((id) => ({ id, providerId: PROVIDER, label: id, enabled: true })),
        pinnedAccount: () => undefined,
        connectedSync: () => true,
        withheldReason: () => undefined,
        markSelected: () => {},
      },
      useWhen: accountUseWhenSource(
        settings,
        () => undefined,
        () => at(14),
        { listActive: () => record },
        () => undefined,
      ),
      // The packaged app's placed work always carries work: [].
      placedWork: {
        score: () => undefined,
        prepare: async (rows: unknown[]) => ({ work: [], samples: [], readings: rows }),
      } as unknown as PlacedWorkScores,
      quota: { latest: () => reading({ a: 90, b: 20 }) },
      flagshipAccountId: () => null,
      decisions: new DecisionStore(openInMemoryDatabase()),
      now: () => at(14),
    });
    expect(await selector.selectForSpawn("t-new", PROVIDER, { model: "gpt-6" })).toBe("b");
  });

  it("counts tasks seeded through the one writer: this Mac's by its record, a moved task on a computer by that computer's report, and not a finished one", () => {
    const db = openInMemoryDatabase();
    const tasks = new TaskService({ db });
    const seed = (
      id: string,
      status: "running" | "cancelled",
      accountId: string | null,
      deviceId?: string,
    ) => seedTask(tasks, { id, title: id, status, accountId, ...(deviceId ? { deviceId } : {}) });
    seed("t-home", "running", "a");
    seed("t-moved", "running", null, "dev-1");
    seed("t-moved-2", "running", null, "dev-1");
    seed("t-other", "running", "b");
    seed("t-moved-done", "cancelled", null, "dev-1");
    const source = accountUseWhenSource(
      new SettingsStore(db),
      () => undefined,
      () => at(14),
      tasks,
      (device, id) => (id.startsWith("t-moved") ? `a@${device}` : undefined),
    );
    expect(source.agentsOn("a")).toBe(1);
    expect(source.agentsOn("a@dev-1")).toBe(2);
    expect(source.agentsOn("a@dev-1", "t-moved")).toBe(1);
  });
});
