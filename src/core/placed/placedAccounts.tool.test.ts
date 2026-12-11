import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { AccountView } from "@shared/accounts";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { type ComputerSignIns, signInPlace } from "@shared/signIns";
import { beforeEach, describe, expect, it } from "vitest";
import { computerSelectors } from "../../../tests/helpers/accountSelectors";
import { requestDeadlinesOnLoadClock, unitLoadClock } from "../../../tests/helpers/budgets";
import { RecommendationTool } from "../routing/recommendationTool";
import { PlacedAccounts } from "./placedAccounts";

beforeEach(() => requestDeadlinesOnLoadClock(unitLoadClock()));

/**
 * FORK-246: on a computer that runs work, the pool a start routes among is
 * built before any pick, so the person's Recommendation tool is asked first,
 * for the task's own project, and the pool and the pick read one answer.
 */

const NOW = Date.parse("2026-12-03T12:00:00Z");
const OPUS = { provider: CLAUDE_PROVIDER_ID, id: "claude-opus-5-5" };

function claude(id: string, useOn: string[]): AccountView {
  return {
    id,
    providerId: CLAUDE_PROVIDER_ID,
    kind: "subscription_oauth",
    label: `${id}@example.com`,
    enabled: true,
    connected: true,
    pinned: false,
    createdAt: 1,
    claudeLogin: "own-folder",
    useOn,
  };
}

const MINI: ComputerSignIns = {
  providers: [],
  accounts: [claude("seat", ["acme"]), claude("max", ["site"])],
  quota: { generatedAt: new Date(NOW).toISOString(), fetchedAt: NOW, providers: [] },
  served: [
    { accountId: "seat", models: [OPUS] },
    { accountId: "max", models: [OPUS] },
  ],
};

async function served(answer: string) {
  const bodies: unknown[] = [];
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk) => {
      text += chunk;
    });
    request.on("end", () => {
      bodies.push(JSON.parse(text));
      response.end(answer);
    });
  });
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const tool = new RecommendationTool({
    setting: () => ({
      kind: "http",
      url: `http://127.0.0.1:${port}/recommend`,
      allowPlainHttp: true,
    }),
    now: () => NOW,
  });
  const accounts = new PlacedAccounts({
    signIns: async () => MINI,
    catalogModels: () => [{ ...OPUS, name: "Claude Opus 5.5" }],
    placeOf: () => signInPlace({ name: "Mac mini", onThisMac: false }),
    selectors: () =>
      computerSelectors(() => MINI, {
        now: () => NOW,
        projectOf: (taskId) => (taskId === "task-acme" ? "acme" : null),
        recommendation: tool,
        useWhen: {
          rule: () => ({ use: "rules", when: [{ k: "tool" }] }),
          preferEnd: () => undefined,
          baseline: () => undefined,
          keepBaseline: () => {},
          agentsOn: () => 0,
          hereNow: () => false,
          lastHereAt: () => undefined,
        },
      }),
    now: () => NOW,
  });
  const pool = await accounts.served("mac-mini", false, "task-acme");
  server.closeAllConnections();
  server.close();
  return { pool, bodies };
}

describe("a computer's pool when every account holds the tool condition", () => {
  it("asks for crew work and the task's project's accounts, and offers the model the tool names", async () => {
    const { pool, bodies } = await served('["seat@mac-mini"]');
    expect(bodies).toEqual([
      {
        provider: CLAUDE_PROVIDER_ID,
        accounts: [{ label: "seat@example.com", key: "seat@mac-mini" }],
        work: "crew",
      },
    ]);
    expect(pool.modelAccounts?.get("anthropic-claude/claude-opus-5-5")).toBe("seat");
  });

  it("offers no model there when the tool names none, so the task takes the next model or waits", async () => {
    const { pool } = await served('["max@mac-mini"]');
    expect(pool.available).toEqual([]);
  });
});
