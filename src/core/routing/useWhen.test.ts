import type { AccountUseWhen, StretchBaseline } from "@shared/accountUseWhen";
import type { QuotaSnapshotView } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { type AccountPool, AccountSelector, type UseWhenSource } from "./accountRouter";
import type { PlacedWorkData, PlacedWorkScores } from "./placedWork";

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

function setup(options: {
  accounts: string[];
  rules?: Record<string, AccountUseWhen>;
  percent?: Record<string, number | undefined>;
  now: () => number;
  pinned?: string;
  preferEnds?: Record<string, number>;
  flagship?: string;
  work?: PlacedWorkData["work"];
  here?: { now: boolean; last?: number };
}) {
  const baselines: Record<string, StretchBaseline> = {};
  const source: UseWhenSource = {
    rule: (key) => options.rules?.[key],
    preferEnd: (key) => options.preferEnds?.[key],
    baseline: (key) => baselines[key],
    keepBaseline: (key, baseline) => {
      baselines[key] = baseline;
    },
    hereNow: () => options.here?.now ?? false,
    lastHereAt: () => options.here?.last,
  };
  const pool: AccountPool = {
    list: () =>
      options.accounts.map((id) => ({ id, providerId: PROVIDER, label: id, enabled: true })),
    pinnedAccount: () => options.pinned,
    connectedSync: () => true,
    withheldReason: () => undefined,
    markSelected: () => {},
  };
  const db = openInMemoryDatabase();
  const placedWork = {
    score: () => undefined,
    prepare: async (rows: unknown[]) => ({
      work: options.work ?? [],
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
    const busy = (account: string, id: string) => ({
      id,
      account,
      device: null,
      provider: PROVIDER,
      model: "gpt-6",
      level: "standard",
      at: at(13),
      closed: null,
      status: "active",
      activity: "running",
    });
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
      work: [busy("spare", "other")],
      now: () => at(14),
    });
    expect(await full.selector.selectForSpawn("t2", PROVIDER, { model: "gpt-6" })).toBe("work");
  });

  it("counts agents working on the account on every computer, and not a task's own slot", async () => {
    const cap: AccountUseWhen = { use: "rules", when: [{ k: "agents", max: 2 }] };
    const row = (id: string, account: string, patch = {}) => ({
      id,
      account,
      device: null,
      provider: PROVIDER,
      model: "gpt-6",
      level: "standard",
      at: at(13),
      closed: null,
      status: "active",
      activity: "running",
      ...patch,
    });
    const { selector } = setup({
      accounts: ["a", "b"],
      rules: { a: cap },
      percent: { a: 90, b: 20 },
      work: [
        row("t-self", "a"),
        row("t-other", "a"),
        // Not counted: finished, waiting on the captain (idle), or another account.
        row("t-done", "a", { status: "done", closed: at(12) }),
        row("t-idle", "a", { activity: "idle" }),
        row("t-b", "b"),
      ],
      now: () => at(14),
    });
    // A pick reads the work list; until one has, no work is counted.
    await selector.pickForSpawn("t-new", PROVIDER, { model: "gpt-6" });
    // A new task sees both running tasks: 2 of 2, full. t-self sees only t-other: 1 of 2.
    expect(selector.ruleAllows("a", "t-new")).toBe(false);
    expect(selector.ruleAllows("a", "t-self")).toBe(true);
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
    ).toEqual({ ok: false, why: "nobody here for 30 minutes", until: at(14, 20) });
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
    const running = {
      id: "t-self",
      account: "a",
      device: null,
      provider: PROVIDER,
      model: "gpt-6",
      level: "standard",
      at: at(13),
      closed: null,
      status: "active",
      activity: "running",
    };
    const { selector } = setup({
      accounts: ["a", "b"],
      rules: { a: cap },
      percent: { a: 90, b: 20 },
      work: [running],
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
});
