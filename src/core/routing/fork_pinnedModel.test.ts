import type { ModelUseWhen } from "@shared/modelUseWhen";
import type { WorkShape } from "@shared/routingPolicy";
import { describe, expect, it } from "vitest";
import type { QuotaService } from "../quota/quotaService";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { ModelRules } from "./modelRules";
import { Router } from "./router";

/**
 * A task pinned to one model (fable-cw5.53.2; docs/helper/fork_usage-lanes.md)
 * in routing: a model merely named runs whatever its own Use when rule says
 * and may go on credits, and a pinned one does neither.
 */

const FABLE = { provider: "anthropic-claude", id: "claude-fable-5-2" };
const KEY = `${FABLE.provider}/${FABLE.id}`;
const NIGHTS: ModelUseWhen = { when: [{ k: "hours", from: 23, to: 7, days: "every" }] };
const NAMED: WorkShape = { kind: "unclear", kind_source: "none", override_model_id: KEY };
const PINNED: WorkShape = { ...NAMED, account_ask: "one", model_ask: KEY };
const TWO_PM = new Date(2026, 11, 9, 14, 0).getTime();

function routed(
  shape: WorkShape,
  options: { rule?: ModelUseWhen; reading?: Record<string, unknown> } = {},
) {
  const db = openInMemoryDatabase();
  const settings = new SettingsStore(db);
  if (options.rule) settings.setModelUseWhen(KEY, options.rule);
  const modelRules = new ModelRules({
    rules: () => settings.modelUseWhen(),
    tasks: { listActive: () => [] },
    hereNow: () => false,
    lastHereAt: () => undefined,
    now: () => TWO_PM,
    pinned: () => false,
  });
  const router = new Router({
    decisions: new DecisionStore(db),
    settings,
    quota: {
      latest: () => undefined,
      latestModels: () => ({
        generatedAt: "now",
        models: [
          {
            provider: "claude",
            id: FABLE.id,
            label: "fable",
            effectivePercentRemaining: 80,
            ...options.reading,
          },
        ],
      }),
    } as unknown as QuotaService,
    availableModels: () => [FABLE],
    modelRules,
  });
  const { result } = router.preview("count the cards", shape, {
    taskId: "t1",
    placed: { work: [], samples: [], charges: {} },
  });
  return { result, router };
}

describe("a pinned model in routing", () => {
  it("waits for its own Use when rule, which a model merely named passes over", () => {
    expect(routed(NAMED, { rule: NIGHTS }).result.choice).toEqual(FABLE);
    const { result, router } = routed(PINNED, { rule: NIGHTS });
    expect(result.choice).toBeUndefined();
    expect(router.modelRuleHolds(FABLE, "t1")).toBe(true);
    expect(routed(PINNED).result.choice).toEqual(FABLE);
  });

  it("never goes on credits once its allowance is spent", () => {
    const spent = { effectivePercentRemaining: 0, onCredits: true };
    expect(routed(NAMED, { reading: spent }).result.choice).toEqual(FABLE);
    expect(routed(PINNED, { reading: spent }).result.choice).toBeUndefined();
  });
});
