import { expect, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { launchClaudeCrew } from "./claudeCrew";
import type { LaunchedApp } from "./launch";
import { pressKey } from "./windowKeys";

/**
 * Use when on a model (FORK-223's part model-rules, docs/use-when.md, "On a
 * model"): in the built app, a rule saved through the real main process holds
 * a model now, and the model's panel in Settings, Intelligence, Models says
 * what holds it and why, reached by keys.
 */

test("a model's Use when rule saved in the app holds it and its panel names the rule", async () => {
  test.setTimeout(3 * 60_000);
  let launched: LaunchedApp | undefined;
  try {
    launched = await launchClaudeCrew();
    const { page } = launched;
    const view = () => page.evaluate(() => window.infinitary.models.slots());
    const model = (await view()).models.find((entry) => entry.slots.length > 0);
    if (!model) throw new Error("the app lists no slotted model");
    const key = `${model.provider}/${model.id}`;
    // Hours that open in two hours hold the model now, whatever the clock reads.
    const from = (new Date().getHours() + 2) % 24;
    const to = (from + 1) % 24;
    await page.evaluate(
      ([k, a, b]) =>
        window.infinitary.models.setUseWhen(k, {
          when: [{ k: "hours", from: Number(a), to: Number(b), days: "every" }],
        }),
      [key, from, to],
    );
    await expect
      .poll(
        async () => (await view()).models.find((entry) => entry.id === model.id)?.useWhenState?.ok,
      )
      .toBe(false);

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Intelligence", exact: true }).click();
    const pill = page.locator(`[data-model-row="${key}"] button`).first();
    await pressKey(pill, "Enter");
    const line = page.locator("[data-model-use-when]");
    await expect(line).toBeVisible();
    await expect(line.locator("[data-use-when-tag]")).toContainText(/waits for/);
    await pressKey(line.getByRole("button", { name: m.settingsUseWhenModelWhyTitle() }), "Enter");
    await expect(line.locator("[data-use-when-why]")).toContainText("Skipped:");
  } finally {
    await launched?.close();
  }
});
