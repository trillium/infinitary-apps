import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { WorkShape } from "@shared/routingPolicy";
import { beforeEach, describe, expect, it } from "vitest";
import { requestDeadlinesOnLoadClock, unitLoadClock } from "../../../tests/helpers/budgets";
import type { QuotaService } from "../quota/quotaService";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { AccountSelector } from "./accountRouter";
import { RecommendationTool } from "./recommendationTool";
import { Router } from "./router";

beforeEach(() => requestDeadlinesOnLoadClock(unitLoadClock()));

const UNCLEAR: WorkShape = { kind: "unclear", kind_source: "none" };

function fakeQuota(models: unknown): QuotaService {
  return {
    latestModels: () => models,
    latest: () => undefined,
  } as unknown as QuotaService;
}

// FORK-246: the router's gate and the pick after it read one answer of the person's
// Recommendation tool, so a model whose every account holds the condition is offered
// only while the tool names one, and otherwise the start takes the Use when wait.
describe("The tool condition through the router", () => {
  const GPT = { provider: "openai-codex", id: "gpt-5.5" };

  async function routed(answer: { status?: number; text: string }, asking?: string) {
    const bodies: { work?: string }[] = [];
    const server = createServer((request, response) => {
      let text = "";
      request.on("data", (chunk) => {
        text += chunk;
      });
      request.on("end", () => {
        bodies.push(JSON.parse(text));
        response.statusCode = answer.status ?? 200;
        response.end(answer.text);
      });
    });
    server.keepAliveTimeout = 0;
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const db = openInMemoryDatabase();
    const now = Date.parse("2026-08-19T12:00:00Z");
    const selector = new AccountSelector({
      pool: {
        list: () =>
          ["seat", "max"].map((id) => ({
            id,
            providerId: "openai-codex",
            label: id,
            enabled: true,
          })),
        pinnedAccount: () => undefined,
        connectedSync: () => true,
        withheldReason: () => undefined,
        markSelected: () => {},
      },
      recommendation: new RecommendationTool({
        setting: () => ({
          kind: "http",
          url: `http://127.0.0.1:${port}/recommend`,
          allowPlainHttp: true,
        }),
        now: () => now,
      }),
      useWhen: {
        rule: () => ({ use: "rules", when: [{ k: "tool" }] }),
        preferEnd: () => undefined,
        baseline: () => undefined,
        keepBaseline: () => {},
        agentsOn: () => 0,
        hereNow: () => false,
        lastHereAt: () => undefined,
      },
      quota: { latest: () => undefined },
      flagshipAccountId: () => null,
      decisions: new DecisionStore(db),
      now: () => now,
    });
    const router = new Router({
      decisions: new DecisionStore(db),
      settings: new SettingsStore(db),
      quota: fakeQuota({
        generatedAt: "now",
        models: [
          { provider: "codex", id: GPT.id, label: "gpt-5.5", effectivePercentRemaining: 80 },
        ],
      }),
      availableModels: () => [GPT],
      servesProject: () => true,
      servesRules: (provider, taskId, modelId, placed) =>
        selector.servesRules(provider, taskId, modelId, placed),
      askTools: (taskId) => selector.askConditioned(taskId),
    });
    // A real call site names the task apart from the options, which gain it only after.
    const prepared = await router.prepare({}, asking);
    const result = router.decide("t1", "trim the log", UNCLEAR, prepared);
    server.closeAllConnections();
    server.close();
    return {
      result,
      bodies,
      pick: await selector.pickForSpawn("t1", "openai-codex", { model: GPT.id }),
    };
  }

  it("starts on the account the tool names, though no answer was kept before routing", async () => {
    const { result, pick, bodies } = await routed({ text: '["max"]' }, "t1");
    // The task is named apart from the options, as every start, move and review names it.
    expect(bodies.map((body) => body.work)).toEqual(["crew"]);
    expect(result?.choice).toEqual(GPT);
    expect(pick.accountId).toBe("max");
  });

  it("offers no model, and takes the Use when wait, when the tool names none or is silent", async () => {
    for (const answer of [{ text: '["nobody"]' }, { status: 500, text: "down" }]) {
      const { result } = await routed(answer, "t1");
      expect(result?.choice).toBeUndefined();
      expect(result?.useWhenOnly).toBe(true);
    }
  });

  it("asks for a computer's pool as that computer, and for this Mac's as the home", async () => {
    const asked: (string | undefined)[] = [];
    const db = openInMemoryDatabase();
    const router = new Router({
      decisions: new DecisionStore(db),
      settings: new SettingsStore(db),
      quota: fakeQuota({ generatedAt: "now", models: [] }),
      availableModels: () => [GPT],
      askTools: async (taskId, deviceId) => {
        asked.push(`${taskId}@${deviceId}`);
      },
    });
    await router.prepare({}, "t1");
    await router.prepare({
      taskId: "t1",
      pool: { available: [GPT], catalog: [], note: "the Mac mini", deviceId: "mac-mini" },
    });
    expect(asked).toEqual(["t1@undefined", "t1@mac-mini"]);
  });

  it("asks as crew work when the route names no task yet", async () => {
    const { bodies } = await routed({ text: '["max"]' });
    expect(bodies.map((body) => body.work)).toEqual(["crew"]);
  });
});
