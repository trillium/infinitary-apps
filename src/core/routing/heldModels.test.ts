import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OPENCODE_FREE_PROVIDER_ID } from "@shared/opencode";
import type { ComputerSignIns } from "@shared/signIns";
import { expect, it } from "vitest";
import { choiceOver } from "../../../tests/helpers/accountSelectors";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { OpenCodeAuthBackend } from "../opencode/opencodeAuth";
import { appPathsFor } from "../paths";
import { AccountVault } from "../pi/accountVault";
import type { QuotaService } from "../quota/quotaService";
import { recordCutOff } from "../quota/spentAllowance";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { actualComputerPool } from "./computerPool";
import { vaultHeldModels } from "./heldModels";
import { ModelSlots } from "./modelSlots";
import { Router, type RoutingPool } from "./router";

/**
 * Intent: the approved OpenCode plan. A spent free limit is a spent reading
 * for that model until its reset: the other free models serve on, and routing
 * moves past the refused one, here and on a computer that runs work.
 */

const STAND_IN = join(import.meta.dirname, "../../../tests/helpers/opencodeStandIn.ts");
const OFFERED = ["hy4-flash-free", "subq-savant-1.4-free"] as const;
const MODELS = OFFERED.map((id) => ({ provider: OPENCODE_FREE_PROVIDER_ID, id }));

/** This Mac's vault with OpenCode's free models turned on. */
async function connected() {
  const home = scratchDir("infinitary-held-models-");
  const scenario = join(home, "scenario.json");
  writeFileSync(
    scenario,
    JSON.stringify({ offered: OFFERED.map((id) => ({ value: `opencode/${id}`, name: id })) }),
  );
  mkdirSync(join(home, "userData"));
  const vault = AccountVault.create(appPathsFor(join(home, "userData")), {
    backends: [
      new OpenCodeAuthBackend({
        env: () => ({ HOME: home, PATH: process.env.PATH }),
        program: () => ({
          command: process.execPath,
          args: [STAND_IN, scenario, join(home, "log.jsonl")],
        }),
      }),
    ],
  });
  const { id } = await vault.add(OPENCODE_FREE_PROVIDER_ID, "oauth", {} as never);
  const refuse = (model: string, resetsAt: number) =>
    recordCutOff(
      {
        providerOf: (account) => vault.get(account)?.providerId,
        latest: () => undefined,
        sensedLeft: () => undefined,
        hold: (account, cutOff, seen) => vault.noteCutOff(account, cutOff, seen),
        holding: () => false,
        refuse: () => {},
        refresh: () => {},
      },
      id,
      { class: "no_headroom", model, resetsAt, freeLimit: true },
      Date.now(),
    );
  return { vault, id, refuse };
}

function routerOf(vault: AccountVault) {
  const db = openInMemoryDatabase();
  const settings = new SettingsStore(db);
  const slots = new ModelSlots({
    settings,
    accounts: () => [
      {
        accountId: "opencode",
        accountLabel: "OpenCode",
        providerId: OPENCODE_FREE_PROVIDER_ID,
        models: MODELS,
      },
    ],
    quotaModels: () => undefined,
  });
  slots.reconcile();
  return new Router({
    slots,
    decisions: new DecisionStore(db),
    settings,
    quota: { latestModels: () => undefined, latest: () => undefined } as unknown as QuotaService,
    availableModels: () => MODELS,
    heldModels: () => vaultHeldModels(vault, Date.now()),
  });
}

/** What the home routes among for a computer that said `vault`'s own rows. */
async function poolThere(vault: AccountVault, id: string): Promise<RoutingPool> {
  const signIns: ComputerSignIns = {
    providers: [],
    accounts: await vault.views(),
    quota: null,
    served: [{ accountId: id, models: MODELS }],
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
const shape = { kind: "retrieval", kind_source: "captain" } as const;
const placed = { work: [], samples: [], charges: {} };

it("moves routing past the refused free model and rests it alone, here and on a computer", async () => {
  const { vault, id, refuse } = await connected();
  refuse(OFFERED[0], Date.now() + 3_600_000);

  expect(vault.cutOff(id)).toBeUndefined();
  expect(vault.modelHolds.standing(id).map((hold) => [hold.model, hold.freeLimit])).toEqual([
    [OFFERED[0], true],
  ]);
  const router = routerOf(vault);
  expect(router.decide("here", "tidy a file", shape, { placed })?.choice).toEqual(MODELS[1]);
  const there = await poolThere(vault, id);
  expect(router.decide("there", "tidy a file", shape, { placed, pool: there })?.choice).toEqual(
    MODELS[1],
  );
});

it("waits for the first reset once every free model is refused", async () => {
  const { vault, id, refuse } = await connected();
  const first = Date.now() + 3_600_000;
  refuse(OFFERED[0], first + 60_000);
  refuse(OFFERED[1], first);

  const router = routerOf(vault);
  const there = await poolThere(vault, id);
  for (const options of [{ placed }, { placed, pool: there }]) {
    const result = router.decide("task", "tidy a file", shape, options);
    expect(result?.choice).toBeUndefined();
    expect(result?.spent).toMatchObject({
      providers: [OPENCODE_FREE_PROVIDER_ID],
      resetsAt: first,
    });
  }
});
