import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { ABILITY_WORDS, KIND_WORDS } from "../../src/shared/connectorWords";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { heroShot } from "./pictures";
import { settingsSection } from "./settings";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * Settings, Integrations: a connected program's abilities and consents
 * change in place (docs/connector.md, "What is kept"; the keyboard
 * principle, docs/keyboard.md "A new feature"; the captain's "let the
 * captain change a connected program's ticked abilities (such as answer)
 * from Settings without removing and reconnecting it").
 *
 * - Promised result: Space on the Answer tick saves the ability and Space
 *   on a consent's tick saves it, each held by the saved connector file and
 *   the integrations view, and the service stays connected throughout.
 * - Data: one connected service with read and talk ticked, seeded in the
 *   data folder the way the connect card leaves it.
 * - Completion signal: `integrations.list()` lists the service with the
 *   ability and grant, and `connector/connector.json` keeps them.
 * - Platform prerequisites: none beyond the hermetic launcher.
 * - Shared resources: none; the app and its folder are this test's own.
 */

let launched: LaunchedApp | undefined;

test.afterEach(async () => {
  await launched?.close();
});

test("Space on a connected program's ticks saves its answer ability and a consent", async () => {
  const userDataDir = scratchDir("infinitary-connector-ticks-");
  const file = join(userDataDir, "connector", "connector.json");
  mkdirSync(join(userDataDir, "connector"), { recursive: true });
  // e2e-fixture: input -- Seed the saved connector file the way the connect card leaves it, which the app reads at start.
  writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      services: [
        {
          name: "duet",
          state: "connected",
          paused: false,
          abilities: ["read", "talk"],
          grants: [],
          asked: { abilities: ["read", "notes", "talk", "answer", "run"], grants: [] },
          connectedAt: Date.now(),
          picks: [],
          channels: {},
        },
      ],
    }),
  );
  launched = await launchApp({ withMockProvider: true, userDataDir });
  const { app, page } = launched;
  const service = async () =>
    (await page.evaluate(() => window.infinitary.integrations.list())).connectors?.find(
      (one) => one.name === "duet",
    );
  await expect.poll(async () => (await service())?.state, { timeout: 15_000 }).toBe("connected");

  await runFromSearch(app, page, "settings.integrations");
  const tab = settingsSection(page, "integrations");
  const answer = tab.locator('[data-connector="duet"] [data-connector-ability="answer"]');
  const read = tab.locator('[data-connector="duet"] [data-connector-ability="read"]');
  await expect(tab.locator('[data-connector="duet"]')).toContainText(ABILITY_WORDS.answer());
  await expect(answer).not.toBeChecked();
  await expect(read).toBeChecked();

  await focusOn(answer);
  await pressKey(answer, " ");
  await expect(answer).toBeChecked();
  await expect.poll(async () => (await service())?.abilities).toEqual(["read", "talk", "answer"]);

  const merge = tab.locator('[data-connector="duet"] [data-connector-grant="merge"]');
  await focusOn(merge);
  await pressKey(merge, " ");
  await expect(merge).toBeChecked();
  await expect(tab.locator('[data-connector="duet"]')).toContainText(KIND_WORDS.merge());
  await expect.poll(async () => (await service())?.grants).toEqual(["merge"]);

  const kept = JSON.parse(readFileSync(file, "utf8")).services[0];
  expect(kept).toMatchObject({
    state: "connected",
    abilities: ["read", "talk", "answer"],
    grants: ["merge"],
  });

  if (process.env.INFINITARY_TASK_EVIDENCE_DIR) {
    await pressKey(merge, " ");
    // Tall enough for the whole row, so the picture holds it without cutting a tick.
    await resizeWindow(app, page, { width: 1200, height: 1100 });
    await heroShot(app, page, {
      region: tab.locator('[data-connector="duet"]'),
      anchors: [
        tab
          .locator("[data-connectors-section]")
          .getByText(m.settingsConnectorTitle(), { exact: true }),
      ],
      name: "connector-allowed",
    });
  }
});
