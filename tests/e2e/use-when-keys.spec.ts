import { expect, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { CLAUDE_CREW_ACCOUNT, launchClaudeCrew } from "./claudeCrew";
import type { LaunchedApp } from "./launch";
import { pressKey, typeToOption } from "./windowKeys";

/**
 * Use when on an account row (FORK-223 part rules-settings, docs/use-when.md,
 * "In Settings"; docs/keyboard.md, "A new feature"): by keys alone the
 * captain opens the line under the crew's account, chooses Only when I say,
 * saves, and the row and the home both say it; then adds Nobody here under
 * By the rules, saves, and the home keeps that rule.
 */

test("an account's Use when line is edited and saved from the keyboard", async () => {
  test.setTimeout(3 * 60_000);
  let launched: LaunchedApp | undefined;
  try {
    launched = await launchClaudeCrew();
    const { page } = launched;
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Intelligence", exact: true }).click();
    const line = page.locator(`[data-use-when-line="${CLAUDE_CREW_ACCOUNT}"]`);
    await expect(line).toContainText(m.settingsUseWhenAlways());

    const opener = line.getByRole("button").first();
    await pressKey(opener, "Enter");
    const editor = page.locator("[data-use-when]");
    await expect(editor).toBeVisible();
    // The editor opens on By the rules; the arrow moves to Only when I say, then Done saves.
    const rules = editor.getByRole("radio", { name: m.settingsUseWhenEditRules() });
    await expect(rules).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(editor.getByRole("radio", { name: m.settingsUseWhenEditSay() })).toBeChecked();
    await pressKey(editor.getByRole("button", { name: m.settingsUseWhenDone() }), "Enter");
    await expect(editor).toBeHidden();
    await expect(line).toContainText(m.settingsUseWhenSay());
    await expect(opener).toBeFocused();
    await expect
      .poll(async () => (await page.evaluate(() => window.infinitary.accounts.useWhen())).rules)
      .toMatchObject({ [CLAUDE_CREW_ACCOUNT]: { use: "say" } });

    await pressKey(opener, "Enter");
    await pressKey(page.getByRole("radio", { name: m.settingsUseWhenEditRules() }), "Space");
    const add = editor.getByRole("combobox", { name: m.settingsUseWhenEditAdd() });
    await typeToOption(add, "away");
    await expect(editor.locator('[data-use-when-condition="away"]')).toBeVisible();
    await pressKey(editor.getByRole("button", { name: m.settingsUseWhenDone() }), "Enter");
    await expect(editor).toBeHidden();
    await expect
      .poll(async () => (await page.evaluate(() => window.infinitary.accounts.useWhen())).rules)
      .toMatchObject({ [CLAUDE_CREW_ACCOUNT]: { use: "rules", when: [{ k: "away" }] } });
  } finally {
    await launched?.close();
  }
});
