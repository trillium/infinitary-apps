import { OPENCODE_FREE_PROVIDER_ID } from "@shared/opencode";
import { GOOGLE_DATA_FENCE } from "@shared/outsideData";
import type { EnvironmentKind } from "@shared/runsIn";
import type { ComputerSignIns } from "@shared/signIns";
import { expect, it } from "vitest";
import { choiceOver } from "../../../tests/helpers/accountSelectors";
import { openCodeStore } from "../../../tests/helpers/opencodeStore";
import { GITHUB_MIT, GITHUB_PRIVATE_MIT } from "../../../tests/helpers/projectLicenses";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { githubProjectLicense, OpenProjects } from "../forge/openProjects";
import { OutsideReads } from "../integrations/outsideReads";
import type { AccountVault } from "../pi/accountVault";
import type { QuotaService } from "../quota/quotaService";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { actualComputerPool } from "./computerPool";
import { ModelSlots } from "./modelSlots";
import { Router, type RoutingPool } from "./router";

/**
 * Intent: OpenCode's free models, Big Pickle among them, take Simple work on
 * MIT-licensed open-source projects; one whose provider may train on prompts
 * never takes another project's work, here or on a computer that runs work.
 * The captain's answer on its review, "We should be using them for
 * development only, not reading my email": nor does a task whose
 * conversation holds words from outside. Real parts: the account vault with
 * OpenCode turned on, the slot record, the router, the project reading and
 * the outside-reads ledger. Stand-ins: the OpenCode program, which
 * speaks its protocol, and the host, which answers with GitHub's own answers.
 */

const BIG_PICKLE = { provider: OPENCODE_FREE_PROVIDER_ID, id: "big-pickle" };
const HY4 = { provider: OPENCODE_FREE_PROVIDER_ID, id: "hy4-flash-free" };

/** This Mac with OpenCode's free models turned on, offering `offered`. */
async function routerOffering(
  offered: { value: string; name: string }[],
  contained?: (taskId: string) => EnvironmentKind | null,
) {
  const { vault, id } = await openCodeStore(offered);
  const db = openInMemoryDatabase();
  const settings = new SettingsStore(db);
  const slots = new ModelSlots({
    settings,
    accounts: () =>
      vault.availableModelsByAccount().map((row) => ({
        accountId: row.accountId,
        accountLabel: row.accountLabel,
        providerId: row.providerId,
        models: row.models,
      })),
    quotaModels: () => undefined,
  });
  slots.reconcile();
  const answers: Record<string, unknown> = {
    express: GITHUB_MIT,
    "express-mail": GITHUB_MIT,
    billing: GITHUB_PRIVATE_MIT,
  };
  const reads = new OutsideReads(scratchDir("fm-outside-reads-"));
  const router = new Router({
    slots,
    decisions: new DecisionStore(db),
    settings,
    quota: { latestModels: () => undefined, latest: () => undefined } as unknown as QuotaService,
    availableModels: () => vault.availableModels(),
    openProjects: new OpenProjects({
      now: Date.now,
      projectOf: (taskId) =>
        taskId in answers
          ? { key: taskId, read: async () => githubProjectLicense(answers[taskId]) }
          : undefined,
    }),
    outsideRead: (taskId) => reads.holds(taskId),
    ...(contained ? { contained } : {}),
  });
  return { vault, id, router, reads };
}

/** What the home routes among for a computer that said `vault`'s own rows. */
async function poolThere(vault: AccountVault, id: string): Promise<RoutingPool> {
  const signIns: ComputerSignIns = {
    providers: [],
    accounts: await vault.views(),
    quota: null,
    served: [{ accountId: id, models: vault.availableModels() }],
  };
  const now = Date.now();
  const pool = actualComputerPool(
    "studio",
    signIns,
    [],
    now,
    choiceOver("studio", signIns, () => now),
  );
  if (!pool) throw new Error("the computer listed what it serves");
  return { ...pool, deviceId: "studio" };
}

// Simple work, the level the free models start at.
const SIMPLE = { kind: "chore", kind_source: "captain" } as const;

async function routed(router: Router, taskId: string, pool?: RoutingPool) {
  const prepared = await router.prepare(pool ? { pool } : {}, taskId);
  const choice = router.decide(taskId, "tidy the README", SIMPLE, prepared)?.choice;
  return choice && { provider: choice.provider, id: choice.id };
}

it("gives Big Pickle a public MIT project's Simple work, and no other project's", async () => {
  const { router } = await routerOffering([{ value: "opencode/big-pickle", name: "Big Pickle" }]);
  expect(await routed(router, "express")).toEqual(BIG_PICKLE);
  expect(await routed(router, "billing")).toBeUndefined();
  expect(await routed(router, "no-project")).toBeUndefined();
});

it("keeps Big Pickle to a public MIT project on a computer that runs work too", async () => {
  const { vault, id, router } = await routerOffering([
    { value: "opencode/big-pickle", name: "Big Pickle" },
  ]);
  const there = await poolThere(vault, id);
  expect(await routed(router, "express", there)).toEqual(BIG_PICKLE);
  expect(await routed(router, "billing", there)).toBeUndefined();
});

it("routes another project's Simple work to a free model that does not train, even when Big Pickle is named", async () => {
  const { router } = await routerOffering([
    { value: "opencode/hy4-flash-free", name: "Hy4 flash Free" },
    { value: "opencode/big-pickle", name: "Big Pickle" },
  ]);
  expect(await routed(router, "billing")).toEqual(HY4);
  const prepared = await router.prepare({}, "billing");
  const named = router.decide(
    "billing",
    "tidy the README",
    { ...SIMPLE, override_model_id: "big-pickle" },
    prepared,
  );
  expect(named?.choice).toMatchObject(HY4);
});

// OpenCode's program runs its own commands on the computer, so the start refuses it by name there
// (docs/worker-environments.md, "What is inside and what stays out").
it("routes no OpenCode model of its own accord to a task whose commands run in a container", async () => {
  const { vault, id, router } = await routerOffering(
    [{ value: "opencode/hy4-flash-free", name: "Hy4 flash Free" }],
    (taskId) => (taskId === "billing" ? "container" : null),
  );
  const there = await poolThere(vault, id);
  expect(await routed(router, "express")).toEqual(HY4);
  expect(await routed(router, "billing")).toBeUndefined();
  expect(await routed(router, "billing", there)).toBeUndefined();
});

it("keeps a public MIT project's task that read words from outside off Big Pickle, named, rerouted or on a computer that runs work", async () => {
  const { vault, id, router, reads } = await routerOffering([
    { value: "opencode/big-pickle", name: "Big Pickle" },
  ]);
  expect(await routed(router, "express-mail")).toEqual(BIG_PICKLE);
  // The task read a Gmail message on another model; the ledger notes its conversation.
  reads.note("express-mail", Date.now(), GOOGLE_DATA_FENCE);
  expect(await routed(router, "express-mail")).toBeUndefined();
  const prepared = await router.prepare({}, "express-mail");
  const named = router.decide(
    "express-mail",
    "tidy the README",
    { ...SIMPLE, override_model_id: "big-pickle" },
    prepared,
  );
  expect(named?.choice).toBeUndefined();
  expect(await routed(router, "express-mail", await poolThere(vault, id))).toBeUndefined();
  // A file from outside in a task's hand-over folder counts too, until the ledger forgets the task.
  reads.saved("express", "invoice-2214.pdf", "Google", Date.now());
  expect(await routed(router, "express")).toBeUndefined();
  reads.forget("express");
  expect(await routed(router, "express")).toEqual(BIG_PICKLE);
});
