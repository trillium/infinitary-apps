import type { ModelUseWhen } from "@shared/modelUseWhen";
import { placementUseWhenWait } from "@shared/placement";
import { servedModelKey } from "@shared/quota";
import type { WorkShape } from "@shared/routingPolicy";
import { describe, expect, it } from "vitest";
import type { QuotaService } from "../quota/quotaService";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { ModelRules } from "./modelRules";
import { type RouteOptions, Router } from "./router";

// FORK-245, the captain's Use when on a model: routing passes over a model
// whose rule does not hold as it passes over a held one, and a model named for
// a task or pinned in Settings still runs.

const OPUS = { provider: "anthropic-claude", id: "claude-opus-5-5" };
const GPT = { provider: "openai-codex", id: "gpt-5.5" };
// A model an account serves that no level places, as when the person set levels in Settings.
const OFF_LEVEL = { provider: "openai-codex", id: "gpt-5-mini" };
const UNCLEAR: WorkShape = { kind: "unclear", kind_source: "none" };
const named = (id: string): WorkShape => ({ ...UNCLEAR, override_model_id: id });

const quota = {
  latest: () => undefined,
  latestModels: () => ({
    generatedAt: "now",
    models: [
      { provider: "claude", id: OPUS.id, label: "opus", effectivePercentRemaining: 80 },
      { provider: "codex", id: GPT.id, label: "gpt-5.5", effectivePercentRemaining: 80 },
    ],
  }),
} as unknown as QuotaService;

type Active = { id: string; model: string; captainWait?: true };

function setup(options: {
  rules: Record<string, ModelUseWhen>;
  now?: Date;
  active?: Active[];
  here?: boolean;
  pinned?: boolean;
  /** Model ids an account's own Use when rule holds on this Mac, and when it next allows them. */
  accountHeld?: string[];
  accountUntil?: number;
  /** Levels in Settings that place OPUS and GPT only, while an account also serves OFF_LEVEL. */
  levels?: boolean;
  /** With levels, a free premium model, which only a premium request reaches, is one of them. */
  premiumFree?: boolean;
}) {
  const db = openInMemoryDatabase();
  const settings = new SettingsStore(db);
  for (const [key, rule] of Object.entries(options.rules)) settings.setModelUseWhen(key, rule);
  if (options.pinned)
    settings.setRoutingSettings({
      ...settings.getRoutingSettings(),
      pins: [{ provider: "codex", id: GPT.id }],
    });
  const now = options.now ?? new Date(2026, 11, 9, 14, 0);
  const rules = new ModelRules({
    rules: () => settings.modelUseWhen(),
    tasks: {
      listActive: () =>
        (options.active ?? []).map((task) => ({
          id: task.id,
          model: task.model,
          accountId: undefined,
          deviceId: undefined,
          delivery: task.captainWait ? { captainWait: {} } : undefined,
        })) as never,
    },
    hereNow: () => options.here ?? false,
    lastHereAt: () => undefined,
    now: () => now.getTime(),
    pinned: (model) =>
      settings
        .getRoutingSettings()
        .pins.some((pin) => servedModelKey(pin) === servedModelKey(model)),
  });
  const router = new Router({
    decisions: new DecisionStore(db),
    settings,
    quota,
    availableModels: () => (options.levels ? [OPUS, GPT, OFF_LEVEL] : [OPUS, GPT]),
    modelRules: rules,
    ...(options.levels
      ? {
          slots: {
            routable: (pooled: { provider: string; id: string }[]) => ({
              models: pooled
                .filter((model) => [OPUS.id, GPT.id].includes(model.id))
                .map((model) => ({ ...model, slot: "medium" }))
                .concat(
                  options.premiumFree
                    ? pooled
                        .filter((model) => model.id === OFF_LEVEL.id)
                        .map((model) => ({ ...model, slot: "premium" }))
                    : [],
                ),
              note: "levels",
              placed: true,
              rung: "placed",
            }),
            state: () => null,
            slotsOf: () => ["medium"],
            listedAmong: () => [],
          } as never,
        }
      : {}),
    ...(options.accountHeld
      ? {
          servesRules: (_provider: string, _task?: string, id?: string) =>
            !options.accountHeld?.includes(id ?? ""),
          ruleWaitUntil: () => options.accountUntil,
        }
      : {}),
  });
  const preview = (shape: WorkShape, more: Partial<RouteOptions> = {}) =>
    router.preview("trim the log", shape, {
      taskId: "task-9",
      placed: { work: [], samples: [], charges: {} },
      ...more,
    });
  return { preview, rules, router };
}

const at = (hour: number) => new Date(2026, 11, 9, hour, 0).getTime();
const NIGHTS: ModelUseWhen = { when: [{ k: "hours", from: 23, to: 7, days: "every" }] };
const key = (model: { provider: string; id: string }) => `${model.provider}/${model.id}`;

describe("a model's own Use when rule in routing", () => {
  it("passes over a model outside its hours and records the rule in Why this model", () => {
    const { preview } = setup({ rules: { [key(OPUS)]: NIGHTS } });
    const { result, reasons } = preview(UNCLEAR);
    expect(result.choice).toEqual(GPT);
    expect(result.useWhenOnly).toBeUndefined();
    expect(reasons.join("\n")).toContain(
      `skipped ${key(OPUS)}: its Use when rule (hours 23:00-7:00 every)`,
    );
  });

  it("uses the model again inside its hours", () => {
    const { preview } = setup({
      rules: { [key(GPT)]: NIGHTS, [key(OPUS)]: NIGHTS },
      now: new Date(2026, 11, 9, 23, 30),
    });
    expect(preview(UNCLEAR).result.useWhenOnly).toBeUndefined();
    expect(preview(UNCLEAR).result.choice).toBeDefined();
  });

  it("waits and says until when once every model's rule holds it, at the earliest opening", () => {
    const { preview } = setup({
      rules: {
        [key(OPUS)]: NIGHTS,
        [key(GPT)]: { when: [{ k: "hours", from: 21, to: 22, days: "every" }] },
      },
    });
    const { result } = preview(UNCLEAR);
    expect(result.choice).toBeUndefined();
    expect(result.useWhenOnly).toBe(true);
    expect(result.useWhenUntil).toBe(new Date(2026, 11, 9, 21, 0).getTime());
    expect(result.useWhenCause).toBe("models");
    expect(
      placementUseWhenWait(result.useWhenUntil, new Date(2026, 11, 9, 14, 0).getTime(), "models")
        .words,
    ).toContain("no model it could use");
  });

  it("holds a model with a full agent cap, counting every task on it but the one being placed", () => {
    const cap: ModelUseWhen = { when: [{ k: "agents", max: 2 }] };
    const full = setup({
      rules: { [key(OPUS)]: cap, [key(GPT)]: cap },
      active: [
        { id: "a", model: OPUS.id },
        { id: "b", model: key(OPUS) },
        { id: "c", model: GPT.id },
        { id: "d", model: OPUS.id, captainWait: true },
      ],
    });
    // Opus holds a and b: full. A task waiting on the captain holds no slot.
    expect(full.preview(UNCLEAR).result.choice).toEqual(GPT);
    expect(full.rules.agentsOn(OPUS)).toBe(2);
    expect(full.rules.agentsOn(OPUS, "a")).toBe(1);
    const none = setup({
      rules: { [key(OPUS)]: cap, [key(GPT)]: cap },
      active: [
        { id: "a", model: OPUS.id },
        { id: "b", model: OPUS.id },
        { id: "c", model: GPT.id },
        { id: "e", model: GPT.id },
      ],
    });
    const result = none.preview(UNCLEAR).result;
    expect(result.useWhenOnly).toBe(true);
    // No clock decides when a slot frees.
    expect(result.useWhenUntil).toBeUndefined();
  });

  it("holds a model while someone is at the computers when it asks for nobody here", () => {
    const away: ModelUseWhen = { when: [{ k: "away", minutes: 10 }] };
    const { preview } = setup({ rules: { [key(OPUS)]: away, [key(GPT)]: away }, here: true });
    expect(preview(UNCLEAR).result.useWhenOnly).toBe(true);
  });

  it("still runs a model a task names", () => {
    const { preview } = setup({ rules: { [key(OPUS)]: NIGHTS } });
    expect(preview(named(OPUS.id)).result.choice).toEqual(OPUS);
    expect(preview(named(key(OPUS))).result.choice).toEqual(OPUS);
  });

  it("still runs a model the captain pinned in Settings", () => {
    const rule = { when: [{ k: "away", minutes: 10 }] } as ModelUseWhen;
    const { preview } = setup({
      rules: { [key(GPT)]: rule, [key(OPUS)]: rule },
      here: true,
      pinned: true,
    });
    expect(preview(UNCLEAR).result.choice).toEqual(GPT);
  });

  it("names a held review model's rule when it passes over the preferred model", () => {
    const { preview } = setup({ rules: { [key(OPUS)]: NIGHTS } });
    const { result } = preview({ ...UNCLEAR, review_model: key(OPUS) });
    expect(result.choice).toEqual(GPT);
    expect(result.preferPassed).toBe("its Use when rule (hours 23:00-7:00 every)");
  });

  it("reads no moment from other models' rules when the task names a model its account holds", () => {
    const { preview } = setup({
      rules: { [key(OPUS)]: { when: [{ k: "hours", from: 15, to: 16, days: "every" }] } },
      accountHeld: [GPT.id],
      accountUntil: at(17),
    });
    const { result } = preview(named(GPT.id));
    expect(result.useWhenOnly).toBe(true);
    // Opus opens at 15:00, but only Gpt was asked for, so the account's 17:00 is the wait.
    expect(result.useWhenUntil).toBe(at(17));
    expect(result.useWhenCause).toBeUndefined();
  });

  it("says a model set to Try first is preferred, so its rule is passed over", () => {
    const rule = { when: [{ k: "away", minutes: 10 }] } as ModelUseWhen;
    const { rules } = setup({
      rules: { [key(GPT)]: rule, [key(OPUS)]: rule },
      here: true,
      pinned: true,
    });
    expect(rules.state(GPT)).toMatchObject({ ok: true, preferred: true });
    expect(rules.state(OPUS)).toMatchObject({ ok: false, preferred: false });
  });

  it("keeps a model a move already passed out, so the held one left waits", () => {
    const { preview } = setup({ rules: { [key(OPUS)]: NIGHTS } });
    const { result } = preview(UNCLEAR, { only: (model) => model.id !== GPT.id });
    expect(result.choice).toBeUndefined();
    expect(result.useWhenCause).toBe("models");
    expect(result.useWhenUntil).toBe(at(23));
  });

  it("waits for the later of an account's and a model's moment on this Mac", () => {
    const { preview } = setup({
      rules: {
        [key(OPUS)]: NIGHTS,
        [key(GPT)]: { when: [{ k: "hours", from: 21, to: 22, days: "every" }] },
      },
      accountHeld: [OPUS.id, GPT.id],
      accountUntil: at(15),
    });
    const { result } = preview(UNCLEAR);
    expect(result.choice).toBeUndefined();
    expect(result.useWhenCause).toBe("both");
    // Opus waits for 23:00, Gpt for 21:00: the account's 15:00 passes before either model opens.
    expect(result.useWhenUntil).toBe(at(21));
  });

  it("says an account's rule alone when no model's own rule holds the task", () => {
    const { preview } = setup({ rules: {}, accountHeld: [OPUS.id, GPT.id], accountUntil: at(15) });
    const { result } = preview(UNCLEAR);
    expect(result.useWhenUntil).toBe(at(15));
    expect(result.useWhenCause).toBeUndefined();
  });

  it("waits for the later moment on a computer's pool, which lists held models as ruled out only", () => {
    const { preview } = setup({
      rules: {
        [key(OPUS)]: NIGHTS,
        [key(GPT)]: { when: [{ k: "hours", from: 21, to: 22, days: "every" }] },
      },
    });
    const pool = {
      available: [],
      catalog: quota.latestModels()?.models ?? [],
      note: "a computer",
      leftOut: [OPUS, GPT],
      ruledOut: [OPUS, GPT],
      ruleUntil: at(15),
    } as unknown as RouteOptions["pool"];
    const { result } = preview(UNCLEAR, { pool });
    expect(result.choice).toBeUndefined();
    expect(result.useWhenCause).toBe("both");
    expect(result.useWhenUntil).toBe(at(21));
  });

  it("changes the routing state a waiting task watches once a held model's rule opens", () => {
    const hours = { [key(OPUS)]: NIGHTS, [key(GPT)]: NIGHTS };
    const outside = setup({ rules: hours }).router.routingState();
    const inside = setup({
      rules: hours,
      now: new Date(2026, 11, 9, 23, 30),
    }).router.routingState();
    expect(inside).not.toBe(outside);
    const cap: ModelUseWhen = { when: [{ k: "agents", max: 1 }] };
    const rules = { [key(OPUS)]: cap, [key(GPT)]: cap };
    const full = setup({ rules, active: [{ id: "a", model: OPUS.id }] }).router.routingState();
    const freed = setup({ rules, active: [] }).router.routingState();
    expect(freed).not.toBe(full);
  });

  // FORK-245, the captain's words: with nothing left, the turn waits and says until when.
  it("waits and says until when once every model the levels place is held, whatever an account serves off them", () => {
    const { preview } = setup({
      rules: { [key(OPUS)]: NIGHTS, [key(GPT)]: NIGHTS },
      levels: true,
    });
    const { result } = preview(UNCLEAR);
    expect(result.choice).toBeUndefined();
    expect(result.useWhenOnly).toBe(true);
    expect(result.useWhenUntil).toBe(at(23));
    expect(result.useWhenCause).toBe("models");
  });

  // The engine never takes a premium model for a task that asked for no premium, so it is not one left.
  it("waits and says until when while a free premium model sits beside held models of the task's own ladder", () => {
    const { preview } = setup({
      rules: { [key(OPUS)]: NIGHTS, [key(GPT)]: NIGHTS },
      levels: true,
      premiumFree: true,
    });
    const { result } = preview(UNCLEAR);
    expect(result.choice).toBeUndefined();
    expect(result.useWhenOnly).toBe(true);
    expect(result.useWhenUntil).toBe(at(23));
  });

  it("waits on a computer's pool too while a free premium model sits beside held ladder models it serves", () => {
    const { preview } = setup({
      rules: { [key(OPUS)]: NIGHTS, [key(GPT)]: NIGHTS },
      levels: true,
      premiumFree: true,
    });
    const pool = {
      available: [OPUS, GPT, OFF_LEVEL],
      catalog: quota.latestModels()?.models ?? [],
      note: "a computer",
      leftOut: [],
      ruledOut: [],
    } as unknown as RouteOptions["pool"];
    const { result } = preview(UNCLEAR, { pool });
    expect(result.choice).toBeUndefined();
    expect(result.useWhenOnly).toBe(true);
    expect(result.useWhenUntil).toBe(at(23));
  });

  it("does not wait while a model the levels place can still take the task", () => {
    const { preview } = setup({ rules: { [key(OPUS)]: NIGHTS }, levels: true });
    const { result } = preview(UNCLEAR);
    expect(result.useWhenOnly).toBeUndefined();
    expect(result.choice).toEqual(GPT);
  });

  // FORK-245, the captain's words: a waiting task starts again when a rule allows it.
  it("changes the routing state when the hours open on a model whose cap its let-go task still fills", () => {
    const rules = {
      [key(OPUS)]: {
        when: [
          { k: "hours" as const, from: 23, to: 7, days: "every" as const },
          { k: "agents" as const, max: 1 },
        ],
      },
    };
    const active = [{ id: "let-go", model: OPUS.id }];
    const before = setup({ rules, active }).router.routingState();
    const after = setup({
      rules,
      active,
      now: new Date(2026, 11, 9, 23, 30),
    }).router.routingState();
    expect(after).not.toBe(before);
  });

  // FORK-245, the captain's choice on the review: the task's Why this model names each skipped model.
  it("saves each model a rule passed over as a typed fact on the routing selection", () => {
    const { preview } = setup({ rules: { [key(OPUS)]: NIGHTS } });
    expect(preview(UNCLEAR).selection?.ruledOut).toEqual([
      { model: key(OPUS), by: NIGHTS.when[0], until: at(23) },
    ]);
  });

  it("saves no skipped model for a task that names its model", () => {
    const { preview } = setup({ rules: { [key(OPUS)]: NIGHTS } });
    expect(preview(named(GPT.id)).selection?.ruledOut).toBeUndefined();
  });

  it("saves no skipped model for a choice a Try first pin decided", () => {
    const { preview } = setup({ rules: { [key(OPUS)]: NIGHTS }, pinned: true });
    const { result, selection } = preview(UNCLEAR);
    expect(result.choice).toEqual(GPT);
    expect(selection?.decidedBy).toBe("pinned");
    expect(selection?.ruledOut).toBeUndefined();
  });

  it("saves no skipped model when every model's rule allows it", () => {
    const { preview } = setup({
      rules: { [key(OPUS)]: NIGHTS },
      now: new Date(2026, 11, 9, 23, 30),
    });
    expect(preview(UNCLEAR).selection?.ruledOut).toBeUndefined();
  });
});

// FORK-245, the captain's choice on the review: a running task moves at its next turn once hours or nobody here stop holding.
describe("a running task on a model whose own rule stops holding", () => {
  const cap: ModelUseWhen = { when: [{ k: "agents", max: 1 }] };

  it("must route again once the model's hours no longer hold", () => {
    expect(setup({ rules: { [key(OPUS)]: NIGHTS } }).router.modelRuleStops(OPUS)).toBe(true);
    expect(
      setup({
        rules: { [key(OPUS)]: NIGHTS },
        now: new Date(2026, 11, 9, 23, 30),
      }).router.modelRuleStops(OPUS),
    ).toBe(false);
  });

  it("must route again while someone is here and the model asks for nobody here", () => {
    const rules = { [key(OPUS)]: { when: [{ k: "away", minutes: 10 }] } } as Record<
      string,
      ModelUseWhen
    >;
    expect(setup({ rules, here: true }).router.modelRuleStops(OPUS)).toBe(true);
    expect(setup({ rules, here: false }).router.modelRuleStops(OPUS)).toBe(false);
  });

  it("keeps its slot when only the agent cap is full", () => {
    const { router } = setup({
      rules: { [key(OPUS)]: cap },
      active: [
        { id: "task-9", model: OPUS.id },
        { id: "other", model: OPUS.id },
      ],
    });
    expect(router.modelRuleStops(OPUS)).toBe(false);
  });

  it("keeps a model set to Try first, which passes over its rule", () => {
    const rules = { [key(GPT)]: NIGHTS };
    expect(setup({ rules, pinned: true }).router.modelRuleStops(GPT)).toBe(false);
    expect(setup({ rules }).router.modelRuleStops(GPT)).toBe(true);
  });
});
