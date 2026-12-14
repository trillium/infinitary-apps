import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { claudeModelName } from "../../src/core/claude/claudeModels";
import { levelList } from "../../src/renderer/src/settings/levelDrops";
import * as m from "../../src/shared/i18n/messages.generated";
import { STARTER_SLOTS } from "../../src/shared/modelSlots";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { expectClaudeConnected, launchSignedInClaude } from "./claudeAccount";
import { writeMockClaudeClient } from "./mockClaudeClient";
import {
  levelLane,
  modelName,
  modelPill,
  modelsSection,
  openModelPanel,
  openModelsBoard,
  setLevelInPanel,
} from "./modelsBoard";
import { pressKey } from "./windowKeys";

/**
 * Simple work only (docs/routing.md, "Slots"), through the Models board a
 * person works: the switch in a model's panel keeps it at Simple, a try at
 * Normal is refused with the place to turn the switch off, and turning it off
 * lets the model go anywhere again. Claude's Haiku stands in for any model:
 * the fact is keyed provider/id and belongs to no provider.
 */

const ACCOUNT = "acct_claude_simple_only";
const [HAIKU_ID] = Object.entries(STARTER_SLOTS["anthropic-claude"] ?? {}).find(([, slots]) =>
  slots.includes("low"),
) ?? [""];
const HAIKU = `anthropic-claude/${HAIKU_ID}`;
const LABEL = claudeModelName(HAIKU_ID) ?? HAIKU_ID;

test("Simple work only keeps a model at Simple and says where to turn it off", async () => {
  test.setTimeout(3 * 60_000);
  const userDataDir = scratchDir("infinitary-e2e-");
  seedAccountStore(userDataDir, "anthropic-claude", ACCOUNT, { recursive: true, mode: 0o700 });
  seedAccountRegistry(
    userDataDir,
    [
      {
        id: ACCOUNT,
        providerId: "anthropic-claude",
        kind: "subscription_oauth",
        label: "Personal Max",
        enabled: true,
        createdAt: Date.parse("2026-08-03T00:00:00Z"),
      },
    ],
    {},
    { mode: 0o600 },
  );
  const app = await launchSignedInClaude(ACCOUNT, {
    withMockProvider: true,
    userDataDir,
    env: {
      INFINITARY_CLAUDE_USAGE_URL: "http://127.0.0.1:9/usage",
      INFINITARY_CLAUDE_CLI: writeMockClaudeClient(join(userDataDir, "claude-stub"), {}),
    },
  });
  try {
    await expectClaudeConnected(app.page, ACCOUNT);
    await app.page.getByRole("button", { name: "Settings" }).click();
    await app.page.getByRole("tab", { name: "Intelligence" }).click();
    await expect(modelsSection(app.page)).toBeVisible({ timeout: 20_000 });
    const models = await openModelsBoard(app.page);

    // Haiku starts at Simple; Sonnet's Normal row is where a try is refused.
    await expect(modelPill(models, "low", HAIKU)).toBeVisible({ timeout: 25_000 });
    await modelPill(models, "medium", HAIKU).waitFor({ state: "detached" });
    const panel = await openModelPanel(app.page, levelLane(models, "low"), LABEL);
    const simpleOnly = panel.getByRole("switch", {
      name: m.settingsLevelsSimpleOnlyLabel({ model: LABEL }),
      exact: true,
    });
    await expect(simpleOnly).toHaveAttribute("aria-checked", "false");

    // Before the switch, Normal is allowed.
    await setLevelInPanel(panel, LABEL, "medium", true);
    await expect(modelPill(models, "medium", HAIKU)).toBeVisible();

    // Turning it on moves the model to Simple alone.
    await pressKey(simpleOnly, "Space");
    await expect(simpleOnly).toHaveAttribute("aria-checked", "true");
    await expect(modelPill(models, "medium", HAIKU)).toHaveCount(0);
    await expect(modelPill(models, "low", HAIKU)).toBeVisible();

    // Normal, Hard and Premium refuse it and name the place to turn it off.
    for (const level of ["medium", "high", "premium"] as const) {
      // The check is aria-disabled, not removed: a press (and the keyboard) still reaches it and gets the reason beside it.
      const box = panel.getByRole("checkbox", {
        name: m.settingsLevelsPanelUseAt({ model: LABEL, level: levelList([level]) }),
        exact: true,
      });
      await expect(box).toHaveAttribute("aria-disabled", "true");
      await box.click({ force: true });
      await expect(panel.getByRole("status")).toHaveText(
        m.settingsLevelsSimpleOnlyRefusal({ model: LABEL }),
      );
      await expect(modelPill(models, level, HAIKU)).toHaveCount(0);
    }
    const saved = await app.page.evaluate(() => window.infinitary.models.slots());
    expect(saved.models.find((row) => row.id === HAIKU_ID)).toMatchObject({
      slots: ["low"],
      simpleOnly: true,
    });
    await expect(modelName(levelLane(models, "low"), LABEL)).toBeVisible();

    // Off again: Normal works.
    await pressKey(simpleOnly, "Space");
    await expect(simpleOnly).toHaveAttribute("aria-checked", "false");
    await setLevelInPanel(panel, LABEL, "medium", true);
    await expect(modelPill(models, "medium", HAIKU)).toBeVisible();
  } finally {
    await app.close();
  }
});
