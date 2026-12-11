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
    availableModels: () => [OPUS, GPT],
    modelRules: rules,
  });
  const preview = (shape: WorkShape, more: Partial<RouteOptions> = {}) =>
    router.preview("trim the log", shape, {
      taskId: "task-9",
      placed: { work: [], samples: [], charges: {} },
      ...more,
    });
  return { preview, rules };
}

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

  it("reads no moment from other models' rules when the task names its model", () => {
    const { preview } = setup({ rules: { [key(OPUS)]: NIGHTS } });
    const { result } = preview(named(GPT.id));
    expect(result.choice).toEqual(GPT);
    expect(result.useWhenOnly).toBeUndefined();
    expect(result.useWhenUntil).toBeUndefined();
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

  it("passes over a held model on a move, which routes among the models left", () => {
    const { preview } = setup({ rules: { [key(OPUS)]: NIGHTS } });
    const { result } = preview(UNCLEAR, { only: () => true });
    expect(result.choice).toEqual(GPT);
  });

  it("waits for the later of an account's and a model's moment on a computer's pool", () => {
    const at = (hour: number) => new Date(2026, 11, 9, hour, 0).getTime();
    const { preview } = setup({
      rules: {
        [key(OPUS)]: NIGHTS,
        [key(GPT)]: { when: [{ k: "hours", from: 21, to: 22, days: "every" }] },
      },
    });
    const pool = {
      available: [OPUS, GPT],
      catalog: quota.latestModels()?.models ?? [],
      note: "a computer",
      leftOut: [OPUS, GPT],
      ruledOut: [OPUS, GPT],
      ruleUntil: at(15),
    } as unknown as RouteOptions["pool"];
    const { result } = preview(UNCLEAR, { pool });
    expect(result.choice).toBeUndefined();
    expect(result.useWhenOnly).toBe(true);
    expect(result.useWhenCause).toBe("both");
    // Opus waits for 23:00, Gpt for 21:00: the account's 15:00 passes before either model opens.
    expect(result.useWhenUntil).toBe(at(21));
  });
});
