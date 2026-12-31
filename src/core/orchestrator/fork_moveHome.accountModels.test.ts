import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { AccountModelRules } from "@shared/fork_accountModels";
import { offeringKey } from "@shared/modelSlots";
import type { QuotaSnapshotView } from "@shared/quota";
import { RUNS_ON_THIS_MAC } from "@shared/repos";
import { devicePlace } from "@shared/signIns";
import { placedTaskFolders } from "@shared/work";
import { expect, it } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { modelLimitsOf } from "../../../tests/helpers/fork_launchFleet";
import type { CrewMachines } from "../placed/crewMachines";
import type { ServedPool } from "../routing/computerPool";
import { RuledAccountSelector } from "../routing/fork_ruledAccountSelector";
import type { SessionFactory } from "../session/session";
import { seedTask } from "../tasks/seedTask";
import { seedProject } from "../workspace/seedProject";

/**
 * A started task moving home under the account model rules
 * (docs/fork_account-models.md). The move knows the model the task runs on
 * and then asks for an account of its provider here, so that account is one
 * the rules let run the model. The move and the selector are the real ones;
 * the computer the task leaves is a stand-in that is out of reach, so the
 * move lands from the home's own copy.
 */

fakeCrewTimersEachTest();

const CLAUDE = "anthropic-claude";
const SOURCE = "source-mac";
const TASK = "meter-units";
const BRANCH = "inf/meter-units";
const HEAD = "383bd2ef035efca835177f7e0a3863aeec7643aa";
const OPUS = { provider: CLAUDE, id: "claude-opus-5-6" };
const FABLE = { provider: CLAUDE, id: "claude-fable-5-2" };
const FABLE_FAMILY = `${CLAUDE}/claude-fable-*`;
/** The captain's first use: `shared` runs Fable and nothing else, and only it runs Fable. */
const FIRST_USE: AccountModelRules = {
  accounts: { shared: [FABLE_FAMILY] },
  only: { [FABLE_FAMILY]: ["shared"] },
};

const snapshot = (percent: Record<string, number>): QuotaSnapshotView => ({
  generatedAt: "2026-12-30T12:00:00Z",
  fetchedAt: Date.parse("2026-12-30T12:00:00Z"),
  providers: Object.keys(percent).map((id) => ({
    provider: "claude",
    label: "Claude",
    accountId: id,
    accountLabel: id,
    status: "ok" as const,
    stale: false,
    windows: [{ id: "weekly", label: "weekly", percentRemaining: percent[id] ?? 0 }],
  })),
});

/** A task started on a computer now out of reach, running `model`, and this computer's two Claude accounts. */
function world(model: typeof OPUS, rules: AccountModelRules) {
  const limits = modelLimitsOf(rules);
  const local = fakeCrewmate();
  const selector = RuledAccountSelector.over(
    { rules: () => limits.rules(), key: () => limits.key() },
    null,
    {
      pool: {
        list: (providerId) =>
          !providerId || providerId === CLAUDE
            ? ["shared", "personal"].map((id) => ({
                id,
                providerId: CLAUDE,
                label: id,
                enabled: true,
              }))
            : [],
        pinnedAccount: () => undefined,
        connectedSync: () => true,
        withheldReason: () => undefined,
        markSelected: () => {},
      },
      // `shared` has the most room, so a pick that read no rule would take it.
      quota: { latest: () => snapshot({ shared: 95, personal: 20 }) },
      flagshipAccountId: () => null,
      decisions: { recordAccount: () => 0, latestRouting: () => undefined } as never,
    },
  );
  const pool: ServedPool = {
    available: [model],
    catalog: [],
    note: "Account on this computer",
    accounts: new Map([[model.provider, "there"]]),
    modelAccounts: new Map([[offeringKey(model), "there"]]),
    passingOver: () => pool,
    servesNow: () => true,
  };
  const devices = [{ id: SOURCE, name: "Source Mac" }];
  const machines: CrewMachines = {
    computers: () => [SOURCE],
    ready: () => false,
    takesMoves: () => true,
    nameOf: () => "Source Mac",
    placeOf: (id) => devicePlace(devices, id),
    folders: (id, task) => placedTaskFolders(join(h.paths.crewmatesDir, id), task),
    factories: () => ({
      pi: {
        backend: "pi",
        open: async () => fakeCrewmate(),
        controlProfile: local.controlProfile,
      } satisfies SessionFactory,
    }),
    served: async () => pool,
    servingAccount: () => undefined,
    accountOf: () => undefined,
    signInsOf: async () => null,
    cutOffOf: () => undefined,
    signInWait: () => undefined,
    knows: () => false,
    install: async () => ({ outcome: "skipped" }),
    prepare: async () => {
      throw new Error("The task starts with a working copy.");
    },
    revision: async () => {
      throw new Error("The move reads no review revision.");
    },
    workStatus: async () => null,
    checkedOut: async () => null,
    bringBranchHome: async () => HEAD,
    accountPlace: () => undefined,
    homeCopy: async () => ({ head: HEAD, branch: BRANCH, repoDir: project.path, at: Date.now() }),
    moveOut: async () => {
      throw new Error("A computer out of reach packs nothing.");
    },
    moveIn: async () => {
      throw new Error("The move lands here.");
    },
    retireMoved: async () => {},
  };
  const h = setup(local, {
    machines,
    routedModel: model,
    accounts: {
      selectForSpawn: (taskId, providerId, crew) =>
        selector.selectForSpawn(taskId, providerId, crew),
      reselectForResume: (taskId, accountId, on) =>
        selector.reselectForResume(taskId, accountId, on),
      labelOf: (accountId) => accountId,
    },
  });
  const project = seedProject(h.db, {
    id: "meter",
    name: "Meter",
    path: join(h.paths.fleetDir, "meter"),
    setupKind: "init",
  });
  mkdirSync(project.path, { recursive: true });
  seedTask(h.tasks, {
    id: TASK,
    title: "Correct the meter units",
    status: "completed",
    repoId: project.id,
    repoDir: project.path,
    deviceId: SOURCE,
    branch: BRANCH,
    sessionFile: "source-before.jsonl",
    model,
  });
  const movedHome = async () => {
    expect(
      (await h.supervisor.moves.requestComputerMove(TASK, RUNS_ON_THIS_MAC, "captain", [], true))
        .ok,
    ).toBe(true);
    while (true) {
      const work = [...h.supervisor.moves.operations()];
      if (work.length === 0) break;
      await Promise.all(work);
    }
    await tick();
    const record = h.tasks.get(TASK);
    local.finishPrompt();
    await h.supervisor.disposeAll();
    return { runsOn: record?.deviceId ?? RUNS_ON_THIS_MAC, account: record?.accountId };
  };
  return { movedHome };
}

it("a move home takes an account the rules let run the task's model, not the one with the most room", async () => {
  expect(await world(OPUS, FIRST_USE).movedHome()).toEqual({
    runsOn: RUNS_ON_THIS_MAC,
    account: "personal",
  });
});

it("a move home takes the one account a model is kept to", async () => {
  const rules = { accounts: {}, only: { [FABLE_FAMILY]: ["personal"] } };
  expect(await world(FABLE, rules).movedHome()).toEqual({
    runsOn: RUNS_ON_THIS_MAC,
    account: "personal",
  });
});

it("a move home chooses as it did before while no rule is saved", async () => {
  expect(await world(OPUS, { accounts: {}, only: {} }).movedHome()).toEqual({
    runsOn: RUNS_ON_THIS_MAC,
    account: "shared",
  });
});
