import { type AccountModelRules, NO_ACCOUNT_MODEL_RULES } from "@shared/fork_accountModels";
import type { QuotaSnapshotView } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import type { AccountPool } from "./accountRouter";
import { accountUseWhenSource } from "./accountUseWhenSource";
import { RuledAccountSelector } from "./fork_ruledAccountSelector";
import { anywayStore } from "./fork_useAnyway";
import type { PlacedWorkScores } from "./placedWork";

/**
 * FORK-1915 (docs/use-when.md, "Use anyway"): the captain asked for a way to
 * prove to the first mate that an account it is not taking still has
 * inference left. One account had room, its rule "at most 10 agents" counted
 * idle tasks, and every other Claude account was spent, so no start and no
 * move could take it.
 */

const PROVIDER = "anthropic-claude";
// Monday 2026-12-28, local time, as the incident: the session reset at 1:20 PM.
const at = (hour: number, minute = 0) => new Date(2026, 11, 28, hour, minute).getTime();
const SESSION_RESET = at(13, 20);
const WEEK_RESET = new Date(2027, 0, 4, 4, 0).getTime();

/** The two Claude accounts' readings: personal spent until 2:30 PM, work at 69% of its session. */
function readings(): QuotaSnapshotView {
  const row = (accountId: string, session: number, sessionReset: number, week: number) => ({
    provider: "claude",
    label: "Claude",
    accountId,
    accountLabel: accountId,
    status: "ok" as const,
    stale: false,
    windows: [
      {
        id: "five_hour",
        label: "session",
        percentRemaining: session,
        resetsAtMs: sessionReset,
        windowSeconds: 18_000,
      },
      {
        id: "seven_day",
        label: "week",
        percentRemaining: week,
        resetsAtMs: WEEK_RESET,
        windowSeconds: 604_800,
      },
    ],
  });
  return {
    generatedAt: new Date(at(11, 20)).toISOString(),
    fetchedAt: at(11, 20),
    providers: [row("personal", 0, at(14, 30), 40), row("work", 69, SESSION_RESET, 95)],
  };
}

/** `firstmate` is the first mate's own account: personal, or work once the seat moved there. */
function setup(
  now: () => number,
  firstmate = "personal",
  modelRules: AccountModelRules = NO_ACCOUNT_MODEL_RULES,
) {
  const db = openInMemoryDatabase();
  const settings = new SettingsStore(db);
  settings.setAccountUseWhen("work", { use: "rules", when: [{ k: "agents", max: 10 }] });
  const tasks = new TaskService({ db });
  // Eleven idle tasks bound to work fill its cap of ten, as the 191 did.
  for (let i = 0; i < 11; i++)
    seedTask(tasks, { id: `idle-${i}`, title: `Idle ${i}`, status: "idle", accountId: "work" });
  const pool: AccountPool = {
    list: (providerId) =>
      ["personal", "work"]
        .map((id) => ({ id, providerId: PROVIDER, label: id, enabled: true }))
        .filter((account) => providerId === undefined || account.providerId === providerId),
    pinnedAccount: () => undefined,
    connectedSync: () => true,
    withheldReason: () => undefined,
    markSelected: () => {},
  };
  const source = { rules: () => modelRules, key: () => JSON.stringify(modelRules) };
  const selector = RuledAccountSelector.over(source, null, {
    pool,
    useWhen: accountUseWhenSource(
      settings,
      () => undefined,
      now,
      tasks,
      () => undefined,
    ),
    placedWork: {
      score: () => undefined,
      prepare: async (rows: unknown[]) => ({ work: [], samples: [], readings: rows }),
    } as unknown as PlacedWorkScores,
    quota: { latest: readings },
    flagshipAccountId: () => firstmate,
    decisions: new DecisionStore(db),
    now,
  });
  return { selector, store: anywayStore(settings), settings };
}

describe("Use anyway", () => {
  it("names the account its rule alone holds while it has room and every other is spent", async () => {
    const { selector } = setup(() => at(11, 20));
    // The incident: no account can be picked for a new crew start.
    expect(await selector.selectForSpawn("new-task", PROVIDER, { model: "claude-opus" })).toBe(
      undefined,
    );
    expect(selector.ruleHeldWithRoom("new-task", PROVIDER, "claude-opus")).toEqual({
      accountId: "work",
      label: "work",
      left: 69,
      by: { k: "agents", max: 10 },
      agents: 11,
      until: SESSION_RESET,
      offer: true,
    });
  });

  const OPUS = { model: "claude-opus" };
  const CAP_HOLDS = { ok: false, by: { k: "agents", max: 10 } };

  // The captain's rule for the pass: it is for the work it was pressed for, and the account's rule,
  // its agent cap included, keeps holding everything else.
  it("lets the first mate alone past the rule until the account's next reset, then holds it again", async () => {
    let now = at(11, 20);
    const { selector, store } = setup(() => now);
    expect(selector.ruleVerdict("work", { kind: "firstmate" })).toMatchObject(CAP_HOLDS);
    expect(selector.nextReset("work")).toBe(SESSION_RESET);

    store.setPass("work", "firstmate", SESSION_RESET, now);
    now = SESSION_RESET - 1;
    expect(selector.ruleVerdict("work", { kind: "firstmate" }).ok).toBe(true);
    expect(selector.ruleVerdict("work", { kind: "crew", taskId: "new-task" })).toMatchObject(
      CAP_HOLDS,
    );
    expect(await selector.selectForSpawn("new-task", PROVIDER, OPUS)).toBe(undefined);
    expect(selector.ruleStates().work).toMatchObject({
      ...CAP_HOLDS,
      passes: [{ for: "firstmate", until: SESSION_RESET }],
    });

    now = SESSION_RESET;
    expect(selector.ruleVerdict("work", { kind: "firstmate" })).toMatchObject(CAP_HOLDS);
    expect(selector.ruleStates().work?.passes).toBeUndefined();
    expect(store.passes(now)).toEqual([]);
  });

  it("lets one task alone past the rule until the account's next reset, and holds every other task and the first mate", async () => {
    let now = at(11, 20);
    const { selector, store } = setup(() => now);
    store.setPass("work", { taskId: "new-task" }, SESSION_RESET, now);
    now = SESSION_RESET - 1;
    expect(await selector.selectForSpawn("new-task", PROVIDER, OPUS)).toBe("work");
    expect(selector.servesRules(PROVIDER, "new-task")).toBe(true);

    expect(await selector.selectForSpawn("other-task", PROVIDER, OPUS)).toBe(undefined);
    expect(selector.ruleHeldWithRoom("other-task", PROVIDER, OPUS.model)).toMatchObject({
      accountId: "work",
      by: { k: "agents", max: 10 },
      agents: 11,
      offer: true,
    });
    expect(selector.ruleVerdict("work", { kind: "firstmate" })).toMatchObject(CAP_HOLDS);
    // Crew work named by no task, as a pool or a wait asks for it, never sees a task's pass.
    expect(selector.ruleVerdict("work", { kind: "crew" })).toMatchObject(CAP_HOLDS);
    expect(selector.servesRules(PROVIDER)).toBe(false);

    now = SESSION_RESET;
    expect(selector.ruleVerdict("work", { kind: "crew", taskId: "new-task" })).toMatchObject(
      CAP_HOLDS,
    );
  });

  // The seat on work after a pass: no rule reads its own account, so the pass's end reads it as a sibling.
  it("reads the rule of the first mate's own account for the pass's end, and keeps the seat's move across a restart", () => {
    const { selector, settings } = setup(() => at(11, 20), "work");
    expect(selector.ruleVerdict("work", { kind: "firstmate" }).ok).toBe(true);
    expect(selector.ruleHoldOf("work", "firstmate")).toEqual({
      by: { k: "agents", max: 10 },
      agents: 11,
    });
    const move = { from: "personal", to: "work" };
    anywayStore(settings).setSeatMove(move);
    expect(anywayStore(settings).seatMove()).toEqual(move);
    anywayStore(settings).setSeatMove(undefined);
    expect(anywayStore(settings).seatMove()).toBeUndefined();
  });

  // docs/fork_account-models.md: the models an account may run are a hard limit nothing passes.
  it("never offers an account its model rule keeps from the task's model", () => {
    const { selector } = setup(() => at(11, 20), "personal", {
      accounts: { work: [`${PROVIDER}/claude-haiku`] },
      only: {},
    });
    expect(selector.ruleHeldWithRoom("new-task", PROVIDER, "claude-opus")).toBeUndefined();
    expect(selector.ruleHeldWithRoom("new-task", PROVIDER, "claude-haiku")?.accountId).toBe("work");
  });

  it("offers Use anyway until the captain switches it off", () => {
    const { selector, store } = setup(() => at(11, 20));
    expect(store.offerOn()).toBe(true);
    store.setOfferOn(false);
    expect(selector.ruleHeldWithRoom("new-task", PROVIDER, "claude-opus")?.offer).toBe(false);
    store.setOfferOn(true);
    expect(selector.ruleHeldWithRoom("new-task", PROVIDER, "claude-opus")?.offer).toBe(true);
  });
});
