import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { regionShot } from "./pictures";
import { launchSecrets } from "./secretsHarness";
import { setThemeViaSettings } from "./theme";

/**
 * SCR-120's approved plan, part pool-settings-ui: the person adds Claude setup
 * tokens in Settings → Intelligence → Subscriptions, puts them in the order a
 * turn tries them and reads which one the next turn runs on. A pasted token
 * appears only as a fingerprint and the saved file never holds its value.
 */

const WORK = "sk-ant-oat01-e2e-box-work-not-a-real-token-1111111111";
const HOME = "sk-ant-oat01-e2e-box-home-not-a-real-token-2222222222";

test("a person adds two tokens, moves one up and pauses it, and sees which token runs next", async () => {
  const userDataDir = scratchDir("infinitary-e2e-");
  const app = await launchSecrets({ userDataDir });
  try {
    const { page } = app;
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Intelligence" }).click();
    const box = page.locator("[data-claude-token-pool]");
    await expect(box).toBeVisible();
    await expect(box.locator("[data-pool-summary]")).toHaveText(m.settingsClaudePoolSummaryNone());

    for (const [name, token] of [
      ["Work", WORK],
      ["Home", HOME],
    ] as const) {
      await box.locator("[data-pool-add]").click();
      const form = box.locator("[data-pool-add-form]");
      await form.getByLabel(m.settingsClaudePoolAddNameLabel()).fill(name);
      await form.getByLabel(m.settingsClaudePoolAddTokenLabel(), { exact: true }).fill(token);
      await form
        .getByRole("button", { name: m.settingsClaudePoolAddSubmit(), exact: true })
        .click();
      await expect(box.locator(`[data-pool-row="${name}"]`)).toBeVisible();
    }

    const names = box.locator("[data-pool-row]");
    await expect(names).toHaveCount(2);
    await expect(box.locator('[data-pool-row="Work"]')).toContainText(
      m.settingsClaudePoolTokenNext(),
    );
    await expect(box.locator("[data-pool-summary]")).toContainText("Work");
    // Only a fingerprint is on screen, never a value.
    await expect(box).not.toContainText("sk-ant-");
    await expect(box.locator("[data-pool-print]").first()).toHaveText(/[0-9a-f]{8}/);

    await regionShot(box, test.info().outputPath("pool-two-tokens.png"));

    // The arrow moves Home above Work, and the next token follows the order.
    await box.locator('[data-pool-row="Home"] [data-pool-up]').click();
    await expect(names.first()).toHaveAttribute("data-pool-row", "Home");
    await expect(box.locator("[data-pool-next]")).toContainText("Home");

    // Pausing Home hands the turn back to Work.
    await box
      .getByRole("switch", { name: m.settingsClaudePoolTokenPauseLabel({ name: "Home" }) })
      .click();
    await expect(box.locator("[data-pool-next]")).toContainText("Work");
    await expect(box.locator("[data-pool-why]")).toHaveText(m.settingsClaudePoolNextFirst());

    await regionShot(box, test.info().outputPath("pool-home-paused.png"));

    await setThemeViaSettings(page, "light", { close: false });
    await page.getByRole("tab", { name: "Intelligence" }).click();
    await regionShot(box, test.info().outputPath("pool-home-paused-light.png"));

    const saved = readFileSync(join(userDataDir, "claude-token-pool.json"), "utf8");
    expect(saved).not.toContain(WORK);
    expect(saved).not.toContain(HOME);
    const file = JSON.parse(saved) as { tokens: { account: string; paused?: boolean }[] };
    expect(file.tokens.map((token) => token.account)).toEqual(["Home", "Work"]);
    expect(file.tokens[0]?.paused).toBe(true);
  } finally {
    await app.close();
  }
});
