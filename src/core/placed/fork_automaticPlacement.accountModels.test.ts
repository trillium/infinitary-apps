import type { AccountModelRules } from "@shared/fork_accountModels";
import { PLACEMENT_FACTS_SINCE } from "@shared/placement";
import type { WorkShape } from "@shared/routingPolicy";
import type { ComputerSignIns } from "@shared/signIns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { facts, macMini, opus, pickWorld } from "../../../tests/helpers/automaticPlacementWorld";
import { launchAccount, modelLimitsOf } from "../../../tests/helpers/fork_launchFleet";
import {
  orderPolicyOnlyRoute,
  preparePolicyOnlyRoute,
} from "../../../tests/helpers/policyOnlyRouting";
import { AccountSelectors, SelectionMarks } from "../computers/accountChoice";
import type { RoutePreview, Router } from "../routing/router";
import type { WorkDevices } from "./workDevices";

/**
 * Automatic placement under the account model rules
 * (docs/fork_account-models.md). A computer that runs work says which models
 * its accounts serve, and the home reads the rules over that: a model the
 * rules keep from every account there is not offered there, so the computer
 * is not chosen for it and the task starts where an account may run it.
 * Placement and every computer's selector are the real ones; routing is a
 * stand-in that answers from the pool it is handed, as the real one does.
 */

const CLAUDE = "anthropic-claude";
const FABLE = "claude-fable-5-2";
const FABLE_FAMILY = `${CLAUDE}/claude-fable-*`;
const NOW = Date.parse("2026-10-14T08:00:00Z");
const named: WorkShape = { kind: "fix", override_model_id: FABLE };

/** What the Mac mini says of itself: one Claude account that serves Fable and Opus. */
const SAID: ComputerSignIns = {
  providers: [],
  accounts: [launchAccount("there")],
  quota: { generatedAt: new Date(NOW).toISOString(), fetchedAt: NOW, providers: [] },
  served: [
    {
      accountId: "there",
      models: [
        { provider: CLAUDE, id: FABLE },
        { provider: CLAUDE, id: "claude-opus-5-5" },
      ],
    },
  ],
};

const serves: RoutePreview = {
  ...opus,
  result: { ...opus.result, choice: { provider: CLAUDE, id: FABLE }, rule: "R0" },
  named: { model: FABLE, served: true, exact: false },
};
const substitutes: RoutePreview = {
  ...opus,
  preferenceRank: 1,
  named: { model: FABLE, served: false, exact: false },
};

/** This computer, which serves Fable, and the Mac mini, whose routing reads the pool the home built for it. */
function world(rules: AccountModelRules) {
  const limits = modelLimitsOf(rules);
  const selectors = new AccountSelectors({
    home: () => null,
    said: () => SAID,
    projectOf: () => null,
    decisions: { recordAccount: () => 0, latestRouting: () => undefined } as never,
    marks: new SelectionMarks(() => NOW),
    now: () => NOW,
    accountModelRules: { rules: () => limits.rules(), key: () => limits.key() },
  });
  const pools: string[][] = [];
  const router = {
    prepare: preparePolicyOnlyRoute,
    inOrder: orderPolicyOnlyRoute,
    dynamicEnabled: () => true,
    preview: (
      _prompt: string,
      _shape: WorkShape,
      prepared: { pool?: { available: { id: string }[] } },
    ) => {
      if (!prepared.pool) return serves;
      const offered = prepared.pool.available.map((model) => model.id);
      pools.push(offered);
      return offered.includes(FABLE) ? serves : substitutes;
    },
    commit: (_taskId: string, preview: RoutePreview) => preview.result,
  } as unknown as Router;
  const w = pickWorld(
    { allowed: () => true, pick: async () => ({ computerId: macMini.id, mode: "start" }) },
    {
      selectors: () => selectors,
      router,
      catalog: () => [
        { provider: CLAUDE, id: FABLE, name: "Claude Fable 5.2" },
        { provider: CLAUDE, id: "claude-opus-5-5", name: "Claude Opus 5.5" },
      ],
      work: {
        onWorkDevice: () => () => {},
        inReach: () => true,
        version: () => ({ contract: PLACEMENT_FACTS_SINCE }),
        ask: async () => ({ ...facts, physicalComputerId: "b".repeat(64), signIns: SAID }),
      } as unknown as WorkDevices,
    },
  );
  return { w, pools };
}

describe("Automatic placement under the account model rules", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(NOW) });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts a model kept to this computer's account here, never on a computer whose accounts the rule keeps from it", async () => {
    const { w, pools } = world({ accounts: {}, only: { [FABLE_FAMILY]: ["home-account"] } });
    try {
      const task = w.task("fable", "Find why the phone hides the Mac mini's crew");
      expect(await w.start(task, named)).toMatchObject({ computerId: null, routed: serves.result });
      // The Mac mini's pool, as the home built it, offers what its account may still run.
      expect(pools.at(-1)).toEqual(["claude-opus-5-5"]);
    } finally {
      w.dispose();
    }
  });

  it("leaves out a computer whose only account's list names other models", async () => {
    const { w, pools } = world({
      accounts: { [`there@${macMini.id}`]: [`${CLAUDE}/claude-opus-*`] },
      only: {},
    });
    try {
      const task = w.task("fable", "Find why the phone hides the Mac mini's crew");
      expect(await w.start(task, named)).toMatchObject({ computerId: null });
      expect(pools.at(-1)).toEqual(["claude-opus-5-5"]);
    } finally {
      w.dispose();
    }
  });

  it("still chooses that computer while no rule keeps its account from the model", async () => {
    const { w, pools } = world({ accounts: {}, only: {} });
    try {
      const task = w.task("fable", "Find why the phone hides the Mac mini's crew");
      expect(await w.start(task, named)).toMatchObject({ computerId: macMini.id });
      expect(pools.at(-1)).toEqual([FABLE, "claude-opus-5-5"]);
    } finally {
      w.dispose();
    }
  });
});
