import type { AccountView } from "@shared/accounts";
import type { DeviceView } from "@shared/devices";
import type { AccountModelRules } from "@shared/fork_accountModels";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { type ComputerSignIns, signInPlace } from "@shared/signIns";
import { describe, expect, it } from "vitest";
import { modelLimitsOf } from "../../../tests/helpers/fork_launchFleet";
import { AccountSelectors, SelectionMarks } from "../computers/accountChoice";
import { DeviceSignIns } from "../devices/deviceSignIns";
import { signInsUnderAccountModels } from "../orchestrator/fork_accountModelGates";
import { accountKey } from "./accountKeys";
import { PlacedAccounts } from "./placedAccounts";

/**
 * The account model rules on a computer that runs work
 * (docs/fork_account-models.md): the home keeps the rules by each account's
 * key there and reads them over what that computer says it serves
 * (`signInsUnderAccountModels`, as `startHomePlacedSessions` wires it), so a
 * model the rules keep from every account there leaves its pool, and one
 * allowed on a single account there binds only that account. The computer
 * itself keeps no rule. Over the real sign-ins reader, pool and selectors.
 */

const NOW = Date.parse("2026-12-30T12:00:00Z");
const MINI: DeviceView = { id: "mini", kind: "work", name: "Mac mini", pairedAt: 1 };
const FABLE = { provider: CLAUDE_PROVIDER_ID, id: "claude-fable-5-2" };
const OPUS = { provider: CLAUDE_PROVIDER_ID, id: "claude-opus-5-6" };
const FABLE_KEY = `${CLAUDE_PROVIDER_ID}/${FABLE.id}`;
const OPUS_KEY = `${CLAUDE_PROVIDER_ID}/${OPUS.id}`;
const FABLE_FAMILY = `${CLAUDE_PROVIDER_ID}/claude-fable-*`;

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

function reading(accountId: string, percentRemaining: number) {
  return {
    provider: "claude",
    label: "Claude",
    accountId,
    status: "ok" as const,
    stale: false,
    windows: [
      {
        id: "five_hour",
        label: "5h",
        percentRemaining,
        resetsAtMs: NOW + 3_600_000,
        windowSeconds: 5 * 3600,
      },
    ],
  };
}

/** What the Mac mini says: two Claude accounts, `x` with the most room, each with its own list. */
function report(lists: Record<string, (typeof FABLE)[]> | undefined): ComputerSignIns {
  return {
    providers: [],
    accounts: [claude("x"), claude("y")],
    quota: {
      generatedAt: new Date(NOW).toISOString(),
      fetchedAt: NOW,
      providers: [reading("x", 90), reading("y", 40)],
    },
    ...(lists
      ? { served: Object.entries(lists).map(([accountId, models]) => ({ accountId, models })) }
      : {}),
  };
}

/** The home's reading of the Mac mini, wired as the core wires it (`buildServices`, `startHomeRouting`). */
function home(rules: AccountModelRules, said: ComputerSignIns) {
  const limits = modelLimitsOf(rules);
  const devices = new DeviceSignIns({
    devices: () => [MINI],
    work: {
      ask: async () => {
        throw new Error("not asked");
      },
      onWorkDevice: () => () => {},
      inReach: () => true,
      version: () => undefined,
    },
    emit: () => {},
    broadcastEvent: () => {},
  });
  devices.changed(MINI.id, said);
  const selectors = new AccountSelectors({
    home: () => null,
    said: (deviceId) => devices.lastSaid(deviceId),
    projectOf: () => null,
    // Every task here was last routed to Fable, which a resume that lost its account picks again for.
    decisions: {
      recordAccount: () => 0,
      latestRouting: () => ({ provider: CLAUDE_PROVIDER_ID, model: FABLE.id }) as never,
    },
    marks: new SelectionMarks(() => NOW),
    accountModelRules: { rules: () => limits.rules(), key: () => limits.key() },
    now: () => NOW,
  });
  const catalogModels = () => [
    { ...FABLE, name: "Claude Fable 5.2" },
    { ...OPUS, name: "Claude Opus 5.6" },
  ];
  const accounts = new PlacedAccounts({
    signIns: signInsUnderAccountModels(devices, () => selectors, catalogModels),
    catalogModels,
    placeOf: () => signInPlace({ name: MINI.name, onThisMac: false }),
    selectors: () => selectors,
    now: () => NOW,
  });
  const pool = async () => {
    const served = await accounts.served(MINI.id, false, "task-1");
    return {
      available: served.available.map((model) => `${model.provider}/${model.id}`).sort(),
      fable: served.modelAccounts?.get(FABLE_KEY),
      opus: served.modelAccounts?.get(OPUS_KEY),
    };
  };
  return { pool, selectors, limits, dispose: () => devices.dispose() };
}

const BOTH = { x: [FABLE, OPUS], y: [FABLE, OPUS] };
const X = accountKey(MINI.id, "x");
const Y = accountKey(MINI.id, "y");

describe("the account model rules on a computer that runs work", () => {
  it("binds each model as before while no rule is saved", async () => {
    const mini = home({ accounts: {}, only: {} }, report(BOTH));
    try {
      expect(await mini.pool()).toEqual({
        available: [FABLE_KEY, OPUS_KEY],
        fable: "x",
        opus: "x",
      });
    } finally {
      mini.dispose();
    }
  });

  it("binds a model only to the account there its rule allows, whatever has more room", async () => {
    // The roomier account runs only Opus, and Fable is kept to the other.
    const mini = home(
      { accounts: { [X]: [OPUS_KEY] }, only: { [FABLE_FAMILY]: [Y] } },
      report(BOTH),
    );
    try {
      expect(await mini.pool()).toEqual({
        available: [FABLE_KEY, OPUS_KEY],
        fable: "y",
        opus: "x",
      });
      const there = mini.selectors.at(MINI.id);
      expect(
        (await there.pickForSpawn("task-1", CLAUDE_PROVIDER_ID, { model: FABLE.id })).accountId,
      ).toBe("y");
      expect(there.offersModel("x", FABLE)).toBe(false);
    } finally {
      mini.dispose();
    }
  });

  it("leaves a model out of that computer's pool when it is kept to an account elsewhere", async () => {
    // Kept to the home's own account `x`: the Mac mini's `x` is another account.
    const mini = home({ accounts: {}, only: { [FABLE_FAMILY]: ["x"] } }, report(BOTH));
    try {
      expect(await mini.pool()).toEqual({ available: [OPUS_KEY], fable: undefined, opus: "x" });
      const there = mini.selectors.at(MINI.id);
      expect(
        (await there.pickForSpawn("task-1", CLAUDE_PROVIDER_ID, { model: FABLE.id })).accountId,
      ).toBeUndefined();
      expect(there.ruleHold("task-1", FABLE)).toEqual({ accountModels: FABLE.id });
    } finally {
      mini.dispose();
    }
  });

  it("does not let this Mac's catalog stand in for a model the rules keep from an account that lists nothing", async () => {
    // An older computer lists no models for its Claude accounts, so the catalog stands in.
    const rules: AccountModelRules = { accounts: { [X]: [OPUS_KEY], [Y]: [OPUS_KEY] }, only: {} };
    const mini = home(rules, report({ x: [], y: [] }));
    try {
      expect(await mini.pool()).toEqual({ available: [OPUS_KEY], fable: undefined, opus: "x" });
      const there = mini.selectors.at(MINI.id);
      expect(
        (await there.pickForSpawn("task-1", CLAUDE_PROVIDER_ID, { model: FABLE.id })).accountId,
      ).toBeUndefined();
    } finally {
      mini.dispose();
    }
  });

  it("binds no account a rule forbids on a computer too old to list what it serves", async () => {
    const mini = home({ accounts: {}, only: { [FABLE_FAMILY]: [Y] } }, report(undefined));
    try {
      const there = mini.selectors.at(MINI.id);
      expect(
        (await there.pickForSpawn("task-1", CLAUDE_PROVIDER_ID, { model: FABLE.id })).accountId,
      ).toBe("y");
      // A conversation that computer opened on the other account is not kept.
      const resumed = await there.reselectForResume("task-1", "x", FABLE);
      expect(resumed.accountId).toBe("y");
      expect(resumed.changed).toBe(true);
    } finally {
      mini.dispose();
    }
  });

  it("reads a rule saved while the computer is connected at its next read, with no new report", async () => {
    const mini = home({ accounts: {}, only: {} }, report(BOTH));
    try {
      expect((await mini.pool()).fable).toBe("x");
      mini.limits.save({ accounts: {}, only: { [FABLE_FAMILY]: [Y] } });
      expect((await mini.pool()).fable).toBe("y");
      mini.limits.setOn(false);
      expect((await mini.pool()).fable).toBe("x");
    } finally {
      mini.dispose();
    }
  });
});
