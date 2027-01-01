import { expect, test } from "@playwright/test";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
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

    // Escape and Cancel close the editor and save nothing; a removed condition goes and comes back.
    const saved = async () =>
      (await page.evaluate(() => window.infinitary.accounts.useWhen())).rules;
    const before = await saved();
    await pressKey(opener, "Enter");
    await pressKey(editor.getByRole("button", { name: m.settingsUseWhenCancel() }), "Enter");
    await expect(editor).toBeHidden();
    await pressKey(opener, "Enter");
    await page.keyboard.press("Escape");
    await expect(editor).toBeHidden();
    expect(await saved()).toEqual(before);
    await pressKey(opener, "Enter");
    const away = editor.locator('[data-use-when-condition="away"]');
    await pressKey(away.getByRole("button"), "Enter");
    await expect(away).toHaveCount(0);
    await typeToOption(editor.getByRole("combobox", { name: m.settingsUseWhenEditAdd() }), "away");
    await expect(away).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await saved()).toEqual(before);

    // Prefer for crew work, Why this account and Switch back, by keys through the row menu.
    const menuItem = async (item: string) => {
      const actions = page
        .locator(`[data-account-row="${CLAUDE_CREW_ACCOUNT}"]`)
        .getByRole("button", { name: m.settingsSubscriptionsRowActions({ account: "Personal" }) });
      await pressKey(actions, "Enter");
      const entry = page.locator(`[data-menu-item="${item}"]`);
      for (let i = 0; i < 30 && !(await entry.evaluate((e) => e === document.activeElement)); i++)
        await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      // A switch leaves the menu open; the keys close it before the next pick.
      if (item === "prefer") await page.keyboard.press("Escape");
    };
    const preferred = page.locator(`[data-use-when-preferred="${CLAUDE_CREW_ACCOUNT}"]`);
    await menuItem("prefer-hour");
    await expect(preferred).toBeVisible();
    await expect(preferred.getByRole("button")).toHaveText(m.settingsUseWhenSwitchBack());
    await pressKey(preferred.getByRole("button"), "Enter");
    await expect(preferred).toHaveCount(0);
    await menuItem("prefer");
    await expect(preferred).toContainText(m.settingsUseWhenPreferSwitched());
    await menuItem("why-account");
    const why = page.locator(`[data-use-when-why="${CLAUDE_CREW_ACCOUNT}"]`);
    await expect(why).toBeVisible();
    await pressKey(why.getByRole("button"), "Enter");
    await expect(why).toHaveCount(0);
  } finally {
    await launched?.close();
  }
});

/**
 * A crewmate working on the account holds it against an agents rule: the row
 * says how many work on it and that it is full, Prefer does not pass the cap,
 * and the home's account list carries the rule (docs/use-when.md, "In
 * Settings").
 */
test("an account held by its agents rule reads full, stays skipped when preferred, and the list carries its rule", async () => {
  test.setTimeout(3 * 60_000);
  const userDataDir = scratchDir("infinitary-use-when-agents-");
  const db = openDatabase(userDataDir);
  seedTask(new TaskService({ db, strict: true }), {
    id: "on-the-crew-account",
    title: "A crewmate working on the crew's account",
    status: "idle",
    accountId: CLAUDE_CREW_ACCOUNT,
  });
  db.close();
  let launched: LaunchedApp | undefined;
  try {
    launched = await launchClaudeCrew({ userDataDir });
    const { page } = launched;
    await page.evaluate(
      (account) =>
        window.infinitary.accounts.setUseWhen(account, {
          use: "rules",
          when: [{ k: "agents", max: 1 }],
        }),
      CLAUDE_CREW_ACCOUNT,
    );
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Intelligence", exact: true }).click();
    const row = page.locator(`[data-account-row="${CLAUDE_CREW_ACCOUNT}"]`);
    await expect(row.locator("[data-use-when-tag]")).toHaveAttribute(
      "aria-label",
      /full\u20031 of 1/,
    );
    const line = page.locator(`[data-use-when-line="${CLAUDE_CREW_ACCOUNT}"]`);
    await expect(line).toContainText("Agents working: 1");

    const actions = row.getByRole("button", {
      name: m.settingsSubscriptionsRowActions({ account: "Personal" }),
    });
    const menuItem = async (item: string) => {
      await pressKey(actions, "Enter");
      const entry = page.locator(`[data-menu-item="${item}"]`);
      for (let i = 0; i < 30 && !(await entry.evaluate((e) => e === document.activeElement)); i++)
        await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
    };
    await menuItem("prefer-hour");
    await expect(page.locator(`[data-use-when-preferred="${CLAUDE_CREW_ACCOUNT}"]`)).toBeVisible();
    await menuItem("why-account");
    const why = page.locator(`[data-use-when-why="${CLAUDE_CREW_ACCOUNT}"]`);
    await expect(why).toContainText(m.settingsUseWhenWhyAgents({ max: 1 }));
    await expect(why).not.toContainText(m.settingsUseWhenWhyPreferred());

    const listed = await page.evaluate(() => window.infinitary.accounts.list());
    expect(listed.find((account) => account.id === CLAUDE_CREW_ACCOUNT)?.useWhen).toMatchObject({
      use: "rules",
      when: [{ k: "agents", max: 1 }],
    });
  } finally {
    await launched?.close();
  }
});
