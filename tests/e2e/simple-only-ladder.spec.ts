import { expect, type Page, test } from "@playwright/test";
import { levelList } from "../../src/renderer/src/settings/levelDrops";
import * as m from "../../src/shared/i18n/messages.generated";
import { customApiBlock, customApiForm, fillCustomApi, saveCustomApi } from "./customApi";
import { startCustomApiFixture } from "./customApiFixture";
import { chooseWhereFirstMateLives } from "./firstLaunch";
import { leaveSettings } from "./handoverCards";
import { type LaunchedApp, launchApp } from "./launch";
import { startMockProvider } from "./mockProvider";
import {
  closeModelPanel,
  levelLane,
  modelPill,
  openModelPanel,
  openModelsBoard,
  setLevelInPanel,
} from "./modelsBoard";
import { promptInput } from "./prompt";
import { readSavedData } from "./savedData";
import {
  SIMPLE_ONLY_FALL_ASK,
  SIMPLE_ONLY_FALL_TITLE,
  SIMPLE_ONLY_NAMED_ASK,
  SIMPLE_ONLY_NAMED_TITLE,
  simpleOnlySpawn,
} from "./scenarios/simpleOnlySpawn";
import { pressKey } from "./windowKeys";

/**
 * Simple work only on the routing ladder (docs/routing.md, "Slots"), through
 * the built app: Normal work that finds no model at Normal or Hard falls to
 * Simple, skips the model kept to simple work, records why, and starts on the
 * other Simple model; a model the captain names still reaches it. Two stand-in
 * models share one provider, so the placement is the app's own.
 */

const KEPT_ID = "kept-1";
const OTHER_ID = "other-1";
/** The offering keys are the custom connection's provider id and the model id; read once connected. */
let KEPT = "";
let OTHER = "";
let ACCOUNT = "";

let launched: LaunchedApp;
let model: Awaited<ReturnType<typeof startMockProvider>>;
let api: Awaited<ReturnType<typeof startCustomApiFixture>>;

test.beforeAll(async () => {
  model = await startMockProvider({ scenarios: [simpleOnlySpawn(() => KEPT)] });
  api = await startCustomApiFixture(model.port, undefined, undefined, undefined, true);
  launched = await launchApp({
    reuseMockProvider: model,
    modelsJson: () => JSON.stringify({ providers: {} }),
  });
});

test.afterAll(async () => {
  await launched.close();
  await api.close();
  await model.close();
});

/** Connects one custom API with both stand-in models, checked and resumed, through its own form. */
async function connectBoth(page: Page): Promise<string> {
  await chooseWhereFirstMateLives(page, "here");
  await page.locator("[data-first-run-gate] [data-connect-custom-api]").click();
  const f = customApiForm(page);
  await fillCustomApi(page, {
    name: "Local server",
    address: api.baseUrl,
    network: "local",
    protocol: "openai-completions",
    models: [{ id: KEPT_ID }, { id: OTHER_ID }],
  });
  expect(await saveCustomApi(page)).toBe("failed");
  await f.savePaused.click();
  const [account] = await page.evaluate(() => window.infinitary.accounts.list());
  if (!account) throw new Error("Missing paused account");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Intelligence" }).click();
  const block = customApiBlock(page, account.id);
  await block.edit.click();
  const g = customApiForm(page);
  for (const id of [KEPT_ID, OTHER_ID]) {
    await g
      .row(id)
      .getByLabel(/^Context tokens/)
      .fill("200000");
    await g
      .row(id)
      .getByLabel(/^Output tokens/)
      .fill("4096");
    await g.row(id).getByLabel(`Reasoning profile for ${id}`).selectOption("");
  }
  expect(await saveCustomApi(page)).toBe("saved");
  await block.resume.click();
  await expect(block.firstmate(OTHER_ID)).toBeEnabled();
  await block.firstmate(OTHER_ID).click();
  return account.id;
}

async function ask(page: Page, words: string) {
  const input = promptInput(page);
  await expect(input).toBeEnabled({ timeout: 30_000 });
  await input.click();
  await input.fill(words);
  await input.press("Enter");
}

async function taskIdOf(page: Page, title: string): Promise<string> {
  let id: string | undefined;
  await expect
    .poll(
      async () => {
        const { tasks } = await page.evaluate(() => window.infinitary.tasks.board());
        id = tasks.find((task) => task.title === title)?.id;
        return id ?? null;
      },
      { timeout: 45_000 },
    )
    .not.toBeNull();
  return id as string;
}

function decisions(taskId: string) {
  return readSavedData(launched.userDataDir, (db) =>
    (
      db
        .prepare("SELECT model, reasons_json FROM routing_decisions WHERE task_id = ? ORDER BY id")
        .all(taskId) as { model: string | null; reasons_json: string }[]
    ).map((row) => ({ model: row.model, reasons: JSON.parse(row.reasons_json) as string[] })),
  );
}

test("a Normal request that falls to Simple skips the Simple-only model and records why; a named one still reaches it", async () => {
  test.setTimeout(3 * 60_000);
  const { page } = launched;
  const accountId = await connectBoth(page);
  const rows = await page.evaluate(() => window.infinitary.models.slots());
  KEPT = `${rows.models.find((row) => row.id === KEPT_ID)?.provider}/${KEPT_ID}`;
  OTHER = `${rows.models.find((row) => row.id === OTHER_ID)?.provider}/${OTHER_ID}`;
  ACCOUNT = accountId;
  await leaveSettings(page);
  // Both models serve Simple alone, so a Normal request has nothing at Normal or Hard.
  for (const key of [KEPT, OTHER]) {
    await page.evaluate((k) => window.infinitary.models.setSlotMembership(k, "low", true), key);
  }
  await page.evaluate((k) => window.infinitary.models.setSimpleOnly(k, true), KEPT);

  await ask(page, SIMPLE_ONLY_FALL_ASK);
  const fell = await taskIdOf(page, SIMPLE_ONLY_FALL_TITLE);
  await expect.poll(() => decisions(fell).length, { timeout: 30_000 }).toBeGreaterThan(0);
  const [first] = decisions(fell);
  expect(first?.model).toContain(OTHER_ID);
  expect(first?.reasons.some((line) => line.includes(`skipped ${KEPT}: kept to simple work`))).toBe(
    true,
  );

  await ask(page, SIMPLE_ONLY_NAMED_ASK);
  const named = await taskIdOf(page, SIMPLE_ONLY_NAMED_TITLE);
  await expect.poll(() => decisions(named).length, { timeout: 30_000 }).toBeGreaterThan(0);
  const [pinned] = decisions(named);
  expect(pinned?.model).toContain(KEPT_ID);
  expect(pinned?.reasons.some((line) => line.includes("kept to simple work"))).toBe(false);
});

test("the switch on the custom model's line keeps it at Simple from the keyboard, and turning it off lets Normal through", async () => {
  test.setTimeout(3 * 60_000);
  const { page } = launched;
  const label = OTHER_ID;
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Intelligence" }).click();
  const line = customApiBlock(page, ACCOUNT).block.getByRole("switch", {
    name: m.settingsLevelsSimpleOnlyLabel({ model: label }),
    exact: true,
  });
  await expect(line).toHaveAttribute("aria-checked", "false");
  await pressKey(line, "Space");
  await expect(line).toHaveAttribute("aria-checked", "true");

  const models = await openModelsBoard(page);
  const panel = await openModelPanel(page, levelLane(models, "low"), label);
  const normal = panel.getByRole("checkbox", {
    name: m.settingsLevelsPanelUseAt({ model: label, level: levelList(["medium"]) }),
    exact: true,
  });
  await expect(normal).toHaveAttribute("aria-disabled", "true");
  await closeModelPanel(models);

  await pressKey(line, "Space");
  await expect(line).toHaveAttribute("aria-checked", "false");
  const again = await openModelPanel(page, levelLane(models, "low"), label);
  await setLevelInPanel(again, label, "medium", true);
  await expect(modelPill(models, "medium", OTHER)).toBeVisible();
});
