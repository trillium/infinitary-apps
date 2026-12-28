import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { AccountView } from "@shared/accounts";
import { AUTOMATIC_COMPUTER, PLACEMENT_FACTS_SINCE, type PlacementFacts } from "@shared/placement";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { RepoView } from "@shared/repos";
import type { ResourceObservation } from "@shared/resources";
import type { ComputerSignIns } from "@shared/signIns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computerSelectors } from "../../../tests/helpers/accountSelectors";
import { requestDeadlinesOnLoadClock, unitLoadClock } from "../../../tests/helpers/budgets";
import { freshDatabase } from "../../../tests/helpers/database";
import {
  orderPolicyOnlyRoute,
  preparePolicyOnlyRoute,
} from "../../../tests/helpers/policyOnlyRouting";
import { RecommendationTool } from "../routing/recommendationTool";
import type { PreparedRouteOptions, RoutePreview, Router } from "../routing/router";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { AutomaticPlacement } from "./automaticPlacement";
import type { ComputerResourceFeed } from "./computerResourceFeed";
import type { WorkDevices } from "./workDevices";

beforeEach(() => requestDeadlinesOnLoadClock(unitLoadClock()));

/**
 * FORK-246: Automatic placement builds a computer's pool after its facts
 * read, which no pick has asked the person's Recommendation tool before, so the
 * pool offers the model only while the tool names a conditioned account
 * there, and the start never opens with no account bound.
 */

const NOW = Date.parse("2026-12-03T12:00:00Z");
const OPUS = { provider: CLAUDE_PROVIDER_ID, id: "claude-opus-5-5" };
const EPOCH = "4f0c2a8e-6b1d-4c3e-9a57-2d8f1e0b7c64";

const observation: ResourceObservation = {
  epoch: EPOCH,
  sequence: 1,
  status: "sampled",
  sampleMs: 250,
  cpu: { logicalCpus: 10, idleFraction: 0.8 },
  memory: {
    totalBytes: 25_165_824 * 1024,
    freeBytes: 12_000_000 * 1024,
    purgeableBytes: 0,
    fileBackedBytes: 0,
  },
};

const notes: RepoView = {
  id: "repo-notes",
  name: "notes",
  path: "/projects/notes",
  setupKind: "clone",
  kind: "project",
  origin: "https://github.com/o/notes.git",
  host: { kind: "github", name: "github.com" },
  delivery: "direct-pr",
  autonomy: false,
  rigor: null,
  runsOn: AUTOMATIC_COMPUTER,
};

const opusRoute: RoutePreview = {
  result: { choice: OPUS, bucket: "high", rule: "R1a" },
  reasons: [],
  preferenceRank: 0,
  requiresReasoningWait: false,
};

function claude(id: string): AccountView {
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
  };
}

const homeFacts: PlacementFacts = {
  system: "macos",
  chip: "arm64",
  physicalComputerId: "a".repeat(64),
  tools: { git: "unavailable" },
  projectAccess: "available",
};

describe("Automatic placement with every account on a computer under the tool condition", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function placed(answer: string, delays = { toolMs: 0, computerMs: 0 }, brokenTool = false) {
    const bodies: unknown[] = [];
    const server = createServer((request, response) => {
      let text = "";
      request.on("data", (chunk) => {
        text += chunk;
      });
      request.on("end", () => {
        bodies.push(JSON.parse(text));
        setTimeout(() => response.end(answer), delays.toolMs);
      });
    });
    server.keepAliveTimeout = 0;
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const tool = new RecommendationTool({
      setting: () => {
        if (brokenTool) throw new Error("the settings database is busy");
        return { kind: "http", url: `http://127.0.0.1:${port}/recommend`, allowPlainHttp: true };
      },
      now: () => NOW,
    });
    const signIns: ComputerSignIns = {
      providers: [],
      accounts: [claude("seat")],
      quota: { generatedAt: new Date(NOW).toISOString(), fetchedAt: NOW, providers: [] },
      served: [{ accountId: "seat", models: [OPUS] }],
    };
    const db = freshDatabase();
    const tasks = new TaskService({ db, strict: true });
    const work = {
      onWorkDevice: () => () => {},
      inReach: () => true,
      version: () => ({ contract: PLACEMENT_FACTS_SINCE }),
      ask: async () => {
        await new Promise((resolve) => setTimeout(resolve, delays.computerMs));
        return {
          system: "macos",
          chip: "arm64",
          physicalComputerId: "d".repeat(64),
          tools: { git: "available" },
          projectAccess: "available",
          signIns,
        };
      },
    } as unknown as WorkDevices;
    const resource = {
      status: "fresh" as const,
      observation,
      ageMs: 0,
      memoryUsedBytes: 13_000_000 * 1024,
    };
    const pools: (PreparedRouteOptions["pool"] | undefined)[] = [];
    const router = {
      prepare: async (options: Parameters<typeof preparePolicyOnlyRoute>[0]) => {
        pools.push(options?.pool);
        return preparePolicyOnlyRoute(options);
      },
      inOrder: orderPolicyOnlyRoute,
      preview: () => opusRoute,
      commit: (_taskId: string, preview: RoutePreview) => preview.result,
    } as unknown as Router;
    const placement = new AutomaticPlacement({
      selectors: () =>
        computerSelectors(() => signIns, {
          now: () => NOW,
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
      tasks,
      resources: {
        onSample: () => () => {},
        readCurrent: async () => {},
        snapshot: () => ({
          computers: [
            { computerId: null, reading: resource },
            { computerId: "mini", reading: resource },
          ],
        }),
        sampledAt: () => undefined,
      } as unknown as ComputerResourceFeed,
      work,
      devices: () => [
        {
          id: "mini",
          kind: "mac",
          name: "Mac mini",
          pairedAt: NOW,
          system: "macos",
          chip: "arm64",
        },
      ],
      router,
      repo: () => notes,
      catalog: () => [{ ...OPUS, name: "Claude Opus 5.5" }],
      now: () => Date.now(),
      running: () => false,
      localFacts: async () => homeFacts,
      home: () => ({ system: "macos", chip: "arm64" }),
    });
    const task = seedTask(tasks, {
      id: "t1",
      title: "Index the notes",
      repoId: notes.id,
      status: "queued",
    });
    try {
      await placement.choose(task, notes, task.title, { kind: "fix" });
    } finally {
      placement.dispose();
      server.closeAllConnections();
      server.close();
    }
    return { pools, bodies };
  }

  it("asks the tool before the pool is built, and binds the account it names", async () => {
    const { pools, bodies } = await placed('["seat@mini"]');
    expect(bodies).toEqual([
      {
        provider: CLAUDE_PROVIDER_ID,
        accounts: [{ label: "seat@example.com", key: "seat@mini" }],
        work: "crew",
      },
    ]);
    const there = pools.find((pool) => pool?.deviceId === "mini");
    expect(there?.modelAccounts?.get("anthropic-claude/claude-opus-5-5")).toBe("seat");
  });

  it("offers no model there when the tool names none, so no start opens unbound", async () => {
    const { pools } = await placed('["nobody"]');
    const there = pools.find((pool) => pool?.deviceId === "mini");
    expect(there?.available).toEqual([]);
  });

  // The facts read gives up at 5 seconds; the tool's ask (up to 2 seconds) is outside that limit.
  it("still reads a computer that answers late when the tool takes nearly its full 2 seconds", async () => {
    const { pools } = await placed('["seat@mini"]', { toolMs: 1_500, computerMs: 4_000 });
    const there = pools.find((pool) => pool?.deviceId === "mini");
    expect(there?.modelAccounts?.get("anthropic-claude/claude-opus-5-5")).toBe("seat");
  }, 20_000);

  // Main reads a computer whose pool cannot be built as unreadable, never as a failed choose.
  it("reads a computer as unreadable when building its pool throws, leaving choose standing", async () => {
    const { pools } = await placed('["seat@mini"]', { toolMs: 0, computerMs: 0 }, true);
    expect(pools.find((pool) => pool?.deviceId === "mini")).toBeUndefined();
  });
});
