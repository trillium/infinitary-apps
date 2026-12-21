import { expect, type Page, test } from "@playwright/test";
import { TaskStore } from "../../src/core/storage/taskRecords";
import * as m from "../../src/shared/i18n/messages.generated";
import { CLAUDE_CREW_ACCOUNT, launchClaudeCrew, type OtherClaude } from "./claudeCrew";
import { leaveSettings } from "./handoverCards";
import { type LaunchedApp, SHORT_TICK } from "./launch";
import { promptInput } from "./prompt";
import { readSavedData } from "./savedData";
import { fableAccount } from "./scenarios/fableAccount";
import { pressKey, typeToOption } from "./windowKeys";

/**
 * The Fable account (docs/use-when.md, "The Fable account"), from the
 * captain's ask (FORK-918): with two Claude accounts, one serves only Fable
 * and the other builds, the setting is on by default, and Fable moves to the
 * other account at the week's end or on Swap now. The journey sets it in
 * Settings by keys alone, then starts tasks on Fable and on Sonnet through
 * the first mate and reads which account each task's record binds.
 *
 * The crew account is the one crew work prefers (`launchClaudeCrew` pins
 * it), so a start that binds the other account shows the rule at work.
 */

const OTHER: OtherClaude = { id: "acct_claude_work", label: "Work", percentRemaining: 90 };
/** The login each account counts as: no sign-in names an email here, so each account's label. */
const CREW_LOGIN = "personal";
const OTHER_LOGIN = "work";

let launched: LaunchedApp | undefined;

test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

async function ask(page: Page, words: string): Promise<void> {
  const input = promptInput(page);
  await expect(input).toBeEnabled({ timeout: 30_000 });
  await input.click();
  await input.fill(words);
  await input.press("Enter");
}

/** Starts a task on the model through the first mate and answers the account its record binds. */
async function startOn(
  app: LaunchedApp,
  model: "Fable" | "Sonnet",
  title: string,
): Promise<string | null> {
  await ask(app.page, `start on ${model}: ${title}`);
  const taskId = () =>
    app.page.evaluate(
      async (wanted) =>
        (await window.infinitary.tasks.board()).tasks.find((task) => task.title === wanted)?.id ??
        null,
      title,
    );
  await expect.poll(taskId, { timeout: 30_000 }).not.toBeNull();
  const id = (await taskId()) as string;
  const bound = () =>
    readSavedData(app.userDataDir, (db) => new TaskStore(db).get(id)?.accountId ?? null);
  await expect.poll(bound, { timeout: 45_000 }).not.toBeNull();
  return bound();
}

const fableView = (page: Page) => page.evaluate(() => window.infinitary.accounts.fable());

/** Opens Settings at the Fable account row and answers its controls. */
async function fableRow(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Intelligence", exact: true }).click();
  const row = page.locator('[data-setting="fable-account"]');
  await expect(row).toBeVisible();
  return {
    row,
    toggle: row.getByRole("switch", { name: m.settingsFableTitle() }),
    choose: row.getByRole("combobox", { name: m.settingsFableChooseLabel() }),
    swap: row.getByRole("button", { name: m.settingsFableSwapNow() }),
  };
}

test("keeps Fable on one Claude account, builds on the other, and swaps them", async () => {
  launched = await launchClaudeCrew({
    otherClaude: OTHER,
    scenarios: [fableAccount],
    env: SHORT_TICK,
  });
  const { page } = launched;

  // On by default: a clock step gives Fable to one login by itself.
  await expect
    .poll(async () => (await fableView(page)).holder, { timeout: 30_000 })
    .not.toBeUndefined();
  expect(await fableView(page)).toMatchObject({ on: true, logins: [CREW_LOGIN, OTHER_LOGIN] });

  // By keys: give Fable to the second account.
  let fable = await fableRow(page);
  await expect(fable.toggle).toHaveAttribute("aria-checked", "true");
  await typeToOption(fable.choose, OTHER_LOGIN);
  await expect.poll(async () => (await fableView(page)).holder).toBe(OTHER_LOGIN);
  await expect(fable.row.getByRole("status")).toContainText(OTHER_LOGIN);
  await leaveSettings(page);
  expect(await startOn(launched, "Fable", "Plan the anchor survey")).toBe(OTHER.id);
  expect(await startOn(launched, "Sonnet", "Build the anchor chart")).toBe(CLAUDE_CREW_ACCOUNT);

  // Swap now, by keys: Fable moves to the crew account and the second one builds.
  fable = await fableRow(page);
  await pressKey(fable.swap, "Enter");
  await expect.poll(async () => (await fableView(page)).holder).toBe(CREW_LOGIN);
  await expect(fable.row.getByRole("status")).toContainText(CREW_LOGIN);
  await leaveSettings(page);
  expect(await startOn(launched, "Fable", "Plan the harbor survey")).toBe(CLAUDE_CREW_ACCOUNT);
  expect(await startOn(launched, "Sonnet", "Build the harbor chart")).toBe(OTHER.id);

  // Off, by keys: every account serves every model, and crew work takes its preferred account.
  fable = await fableRow(page);
  await pressKey(fable.toggle, "Space");
  await expect.poll(async () => (await fableView(page)).on).toBe(false);
  await expect(fable.choose).toBeHidden();
  await leaveSettings(page);
  expect(await startOn(launched, "Sonnet", "Build the reef chart")).toBe(CLAUDE_CREW_ACCOUNT);
  fable = await fableRow(page);
  await pressKey(fable.toggle, "Space");
  await expect.poll(async () => (await fableView(page)).holder).toBe(CREW_LOGIN);
});
