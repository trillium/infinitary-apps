import type { AccountUseWhen } from "@shared/accountUseWhen";
import type { ApprovalMode } from "@shared/approvalMode";
import type { Slot } from "@shared/modelSlots";
import type { WorkShape } from "@shared/routingPolicy";
import { describe, expect, it } from "vitest";
import type { QuotaService } from "../quota/quotaService";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { AccountSelector } from "./accountRouter";
import { accountUseWhenSource } from "./accountUseWhenSource";
import { ModelSlots } from "./modelSlots";
import { Router } from "./router";

// docs/use-when.md, "When nothing is allowed": a start whose models a rule
// holds waits and says until when. Routing takes an unnamed task only onto a
// pinned model or one the levels place, so a key serving models on no level
// never stands in for the held ones. The account pick reads each account's
// saved rule and Use on; the starter map is the levels unless the person
// placed models themselves.
describe("A start's limit wait with only models on no level left", () => {
  const UNCLEAR: WorkShape = { kind: "unclear", kind_source: "none" };
  const OPUS = { provider: "anthropic-claude", id: "claude-opus-5-5" };
  const SONNET = { provider: "anthropic-claude", id: "claude-sonnet-5-5" };
  const TERRA = { provider: "openai-codex", id: "gpt-6.1-terra" };
  const KIMI = { provider: "openrouter", id: "moonshotai/kimi-k3" };
  // A rule's hours are read in this computer's time zone.
  const at = (hour: number) => new Date(2026, 7, 19, hour, 0).getTime();
  const nights: AccountUseWhen = {
    use: "rules",
    when: [{ k: "hours", from: 23, to: 7, days: "every" }],
  };
  type Seat = { id: string; providerId: string; rule?: AccountUseWhen; projects?: string[] };
  function routerOver(
    seats: Seat[],
    models: { provider: string; id: string }[],
    own: {
      pins?: { provider: string; id: string }[];
      placed?: [{ provider: string; id: string }, Slot][];
      mode?: ApprovalMode;
    } = {},
  ) {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setRoutingSettings({ ...settings.getRoutingSettings(), pins: own.pins ?? [] });
    const slots = new ModelSlots({
      settings,
      accounts: () =>
        seats.map((seat) => ({
          accountId: seat.id,
          accountLabel: seat.id,
          providerId: seat.providerId,
          models: models.filter((model) => model.provider === seat.providerId),
        })),
      quotaModels: () => undefined,
    });
    for (const [model, slot] of own.placed ?? [])
      slots.setSlotMembership(`${model.provider}/${model.id}`, slot, true);
    for (const seat of seats) if (seat.rule) settings.setAccountUseWhen(seat.id, seat.rule);
    const accounts = new AccountSelector({
      pool: {
        list: (providerId?: string) =>
          seats
            .filter((seat) => providerId === undefined || seat.providerId === providerId)
            .map((seat) => ({
              id: seat.id,
              providerId: seat.providerId,
              label: seat.id,
              enabled: true,
            })),
        pinnedAccount: () => undefined,
        connectedSync: () => true,
        withheldReason: () => undefined,
        markSelected: () => {},
        limitedToSync: (accountId) => seats.find((seat) => seat.id === accountId)?.projects,
      },
      useWhen: accountUseWhenSource(
        settings,
        () => undefined,
        () => at(14),
        { listActive: () => [] },
        () => undefined,
      ),
      quota: { latest: () => undefined },
      flagshipAccountId: () => null,
      decisions: new DecisionStore(db),
      projectOf: () => "project-site",
      now: () => at(14),
    });
    return new Router({
      decisions: new DecisionStore(db),
      settings,
      quota: {
        latestModels: () => ({
          generatedAt: "now",
          models: [
            { provider: "claude", id: OPUS.id, label: "opus", effectivePercentRemaining: 80 },
            { provider: "claude", id: SONNET.id, label: "sonnet", effectivePercentRemaining: 80 },
            { provider: "codex", id: TERRA.id, label: "terra", effectivePercentRemaining: 80 },
          ].filter((row) => models.some((model) => model.id === row.id)),
        }),
        latest: () => undefined,
      } as unknown as QuotaService,
      availableModels: () => models,
      slots,
      crewMode: () => own.mode ?? "full",
      servesProject: (provider, taskId, modelId, placed) =>
        accounts.servesProject(provider, taskId, modelId, placed),
      servesRules: (provider, taskId, modelId, placed) =>
        accounts.servesRules(provider, taskId, modelId, placed),
      ruleWaitUntil: (taskId) => accounts.ruleWaitUntil(taskId),
    });
  }

  const decide = (router: Router, shape: WorkShape) =>
    router.decide("task-1", "trim the log", shape, {
      taskId: "task-1",
      placed: { work: [], samples: [], charges: {} },
    });

  it("waits on Use when and names when its rule next allows a placed model", () => {
    const router = routerOver(
      [
        { id: "claude", providerId: "anthropic-claude", rule: nights },
        { id: "key", providerId: "openrouter" },
      ],
      [OPUS, SONNET, KIMI],
    );
    const result = decide(router, UNCLEAR);
    expect(result?.choice).toBeUndefined();
    expect(result?.useOnOnly).toBeUndefined();
    expect(result?.useWhenOnly).toBe(true);
    expect(result?.useWhenUntil).toBe(at(23));
  });

  // An unclear task asks for high, whose ladder falls back only to medium,
  // so the key's model placed at low never takes it.
  it("waits on Use when while the only free placed model sits off the task's ladder", () => {
    const router = routerOver(
      [
        { id: "claude", providerId: "anthropic-claude", rule: nights },
        { id: "key", providerId: "openrouter" },
      ],
      [OPUS, SONNET, KIMI],
      {
        placed: [
          [OPUS, "high"],
          [SONNET, "medium"],
          [KIMI, "low"],
        ],
      },
    );
    const result = decide(router, UNCLEAR);
    expect(result?.choice).toBeUndefined();
    expect(result?.useWhenOnly).toBe(true);
    expect(result?.useWhenUntil).toBe(at(23));
  });

  // A pin is taken wherever it sits, so the pinned Claude model the rule
  // holds is what the task waits for, not the Codex level the mode keeps out.
  it("waits on Use when for a pinned model on no level that its rule holds", () => {
    const router = routerOver(
      [
        { id: "claude", providerId: "anthropic-claude", rule: nights },
        { id: "codex", providerId: "openai-codex" },
      ],
      [OPUS, TERRA],
      { pins: [OPUS], placed: [[TERRA, "medium"]], mode: "auto" },
    );
    const result = decide(router, UNCLEAR);
    expect(result?.choice).toBeUndefined();
    expect(result?.approvalOnly).toBeUndefined();
    expect(result?.useWhenOnly).toBe(true);
    expect(result?.useWhenUntil).toBe(at(23));
  });

  it("says the Use on wait when Use on keeps a placed model out beside a Use when hold", () => {
    const router = routerOver(
      [
        { id: "claude", providerId: "anthropic-claude", projects: ["project-other"] },
        { id: "codex", providerId: "openai-codex", rule: nights },
        { id: "key", providerId: "openrouter" },
      ],
      [OPUS, SONNET, TERRA, KIMI],
    );
    const result = decide(router, UNCLEAR);
    expect(result?.choice).toBeUndefined();
    expect(result?.useOnOnly).toBe(true);
    expect(result?.useWhenOnly).toBeUndefined();
  });
});
