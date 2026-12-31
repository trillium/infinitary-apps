import { expect, type Page, test } from "@playwright/test";
import { reportSummary } from "@shared/feed";
import { TaskStore } from "../../src/core/storage/taskRecords";
import * as m from "../../src/shared/i18n/messages.generated";
import { CLAUDE_CREW_ACCOUNT, launchClaudeCrew, type OtherClaude } from "./claudeCrew";
import type { LaunchedApp } from "./launch";
import {
  CLAUDE_CREW_MODEL,
  CLAUDE_CREWMATE_MARKER,
  SPAWN_PROMPT_MARKER,
  STEER_PROMPT_MARKER,
} from "./mockProvider";
import { reportLine, taskKey } from "./rails";
import { readSavedData } from "./savedData";
import {
  ACCOUNT_MODELS_FIRST_REPORT,
  ACCOUNT_MODELS_MARKER,
  ACCOUNT_MODELS_SECOND_REPORT,
  ACCOUNT_MODELS_STEER,
  accountModels,
} from "./scenarios/fork_accountModels";
import { pressKey } from "./windowKeys";

/**
 * The account model rules in the running app (docs/fork_account-models.md),
 * over two stand-in Claude accounts. The first is Prefer for crew work, so
 * every crewmate would start on it; the rules alone decide otherwise. The
 * crewmates run on one named Claude model, the launcher's own.
 */

const OTHER: OtherClaude = { id: "acct_claude_second", label: "Personal B", percentRemaining: 90 };
const [, MODEL = ""] = CLAUDE_CREW_MODEL.split("/");
/** A Claude family the crew's model is not of, for a rule that leaves that model out. */
const OTHER_FAMILY = MODEL.includes("fable") ? "opus" : "fable";

let launched: LaunchedApp | undefined;

test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

const titleOf = (name: string) => `${ACCOUNT_MODELS_MARKER} ${name} ${CLAUDE_CREWMATE_MARKER}`;

/** Asks for one crewmate and answers its key and id once the board holds it. */
async function commission(page: Page, title: string): Promise<{ key: string; id: string }> {
  const input = page.getByRole("textbox", { name: "Task prompt" });
  await expect(input).toBeEnabled({ timeout: 30_000 });
  await input.click();
  await input.fill(`${SPAWN_PROMPT_MARKER} ${title}`);
  await input.press("Enter");
  const key = await taskKey(page, title);
  const id = (await page.evaluate(
    async (wanted) =>
      (await window.infinitary.tasks.board()).tasks.find((task) => task.title === wanted)?.id,
    title,
  )) as string;
  return { key, id };
}

const reported = (page: Page, key: string, text: string) =>
  expect(reportLine(page, key).filter({ hasText: reportSummary(text) })).toBeVisible({
    timeout: 60_000,
  });

test("a model kept to one account starts only there, and running work lets go of an account a new rule forbids", async () => {
  test.setTimeout(6 * 60_000);
  launched = await launchClaudeCrew({ scenarios: [accountModels()], otherClaude: OTHER });
  const { page, userDataDir } = launched;
  const record = (id: string) => readSavedData(userDataDir, (db) => new TaskStore(db).get(id));
  const rules = () => page.evaluate(() => window.infinitary.accounts.modelRules());

  // With no rule, crew work starts on the account preferred for it.
  const first = await commission(page, titleOf("one"));
  await reported(page, first.key, ACCOUNT_MODELS_FIRST_REPORT);
  expect(record(first.id)).toMatchObject({
    accountId: CLAUDE_CREW_ACCOUNT,
    model: CLAUDE_CREW_MODEL,
  });

  // The rule is saved mid-task, on the model the task runs and away from its account.
  await page.evaluate(
    ([model, account]) =>
      window.infinitary.accounts.setModelOnlyOn({ model, accounts: [{ account }] }),
    [MODEL, OTHER.label] as const,
  );
  expect((await rules()).rules.only).toEqual({ [CLAUDE_CREW_MODEL]: [OTHER.id] });

  // Its next words take no turn on the forbidden account: it reopens on the allowed one.
  const input = page.getByRole("textbox", { name: "Task prompt" });
  await input.click();
  await input.fill(`${STEER_PROMPT_MARKER}${titleOf("one")}: ${ACCOUNT_MODELS_STEER}`);
  await input.press("Enter");
  await expect.poll(() => record(first.id)?.accountId, { timeout: 60_000 }).toBe(OTHER.id);
  await reported(page, first.key, ACCOUNT_MODELS_SECOND_REPORT);
  expect(record(first.id)?.accountId).toBe(OTHER.id);

  // New work on that model starts on the account it is kept to, never the preferred one.
  const second = await commission(page, titleOf("two"));
  await reported(page, second.key, ACCOUNT_MODELS_FIRST_REPORT);
  expect(record(second.id)?.accountId).toBe(OTHER.id);
  const reasons = readSavedData(userDataDir, (db) =>
    (
      db
        .prepare("SELECT reasons_json FROM decisions WHERE kind = 'account' AND task_id = ?")
        .all(second.id) as { reasons_json: string }[]
    )
      .map((row) => row.reasons_json)
      .join("\n"),
  );
  expect(reasons).toContain(`skipped Personal: ${MODEL} is kept to another account`);

  // Kept from every account, the model waits and starts on none.
  await page.evaluate(
    ([model, account, family]) =>
      window.infinitary.accounts
        .setAccountModels({ account, models: [family] })
        .then(() => window.infinitary.accounts.setModelOnlyOn({ model, accounts: [{ account }] })),
    [MODEL, CLAUDE_CREW_ACCOUNT, OTHER_FAMILY] as const,
  );
  const third = await commission(page, titleOf("three"));
  // No account may run it, so it is no longer offered: the work waits for its model as for any
  // model nothing serves, and binds no account.
  await expect
    .poll(() => record(third.id)?.shape?.placement_wait?.kind, { timeout: 60_000 })
    .toBe("model");
  expect(record(third.id)?.accountId ?? null).toBeNull();
  await expect(reportLine(page, third.key)).toHaveCount(0);

  // Once the rules allow an account again, the waiting work starts by itself.
  await page.evaluate(
    (model) => window.infinitary.accounts.setModelOnlyOn({ model, accounts: null }),
    MODEL,
  );
  await reported(page, third.key, ACCOUNT_MODELS_FIRST_REPORT);
  expect(record(third.id)?.accountId).toBe(OTHER.id);
});

test("Settings says which models an account runs, and the switch turns the rules off and on from the keyboard", async () => {
  test.setTimeout(6 * 60_000);
  launched = await launchClaudeCrew({ scenarios: [accountModels()], otherClaude: OTHER });
  const { page, userDataDir } = launched;
  const record = (id: string) => readSavedData(userDataDir, (db) => new TaskStore(db).get(id));
  const rules = () => page.evaluate(() => window.infinitary.accounts.modelRules());
  expect((await rules()).on).toBe(true);

  // The preferred account runs only another family, and that family runs only on it.
  await page.evaluate(
    ([account, family]) =>
      window.infinitary.accounts
        .setAccountModels({ account, models: [family] })
        .then(() =>
          window.infinitary.accounts.setModelOnlyOn({ model: family, accounts: [{ account }] }),
        ),
    [CLAUDE_CREW_ACCOUNT, OTHER_FAMILY] as const,
  );
  const ruled = await commission(page, titleOf("ruled"));
  await reported(page, ruled.key, ACCOUNT_MODELS_FIRST_REPORT);
  expect(record(ruled.id)?.accountId).toBe(OTHER.id);

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Intelligence", exact: true }).click();
  const family = `claude-${OTHER_FAMILY}-*`;
  const line = page.locator(`[data-account-models-line="${CLAUDE_CREW_ACCOUNT}"]`);
  await expect(line.locator('[data-account-models="only"]')).toContainText(
    `${m.settingsAccountModelsOnly()} ${family}`,
  );
  await expect(line.locator('[data-account-models="only-here"]')).toContainText(
    `${m.settingsAccountModelsOnlyHere()} ${family}`,
  );
  const otherLine = page.locator(`[data-account-models-line="${OTHER.id}"]`);
  await expect(otherLine.locator('[data-account-models="never"]')).toContainText(
    m.settingsAccountModelsNever(),
  );
  await expect(otherLine).toContainText(`claude-${OTHER_FAMILY}-`);
  // The saved models are drawn in the code font.
  await expect(line.locator('[data-account-models="only"] span')).toHaveCSS(
    "font-family",
    /monospace/,
  );

  // Kept to both accounts, the family is neither's alone, and each line says so.
  await page.evaluate(
    ([model, one, other]) =>
      window.infinitary.accounts.setModelOnlyOn({
        model,
        accounts: [{ account: one }, { account: other }],
      }),
    [OTHER_FAMILY, CLAUDE_CREW_ACCOUNT, OTHER.label] as const,
  );
  for (const each of [line, otherLine]) {
    await expect(each.locator('[data-account-models="shared-here"]')).toContainText(
      `${m.settingsAccountModelsSharedHere()} ${family}`,
    );
    await expect(each.locator('[data-account-models="only-here"]')).toHaveCount(0);
  }

  // Off from the keyboard: the lines go, the saved rules stay, and work starts as before the feature.
  const toggle = page.getByRole("switch", { name: m.settingsAccountModelRulesTitle() });
  await expect(toggle).toBeChecked();
  await pressKey(toggle, "Space");
  await expect(toggle).not.toBeChecked();
  await expect(line).toHaveCount(0);
  const off = await rules();
  expect(off.on).toBe(false);
  expect(off.rules.accounts).toEqual({
    [CLAUDE_CREW_ACCOUNT]: [`anthropic-claude/${family}`],
  });
  await page.keyboard.press("Escape");
  const free = await commission(page, titleOf("free"));
  await reported(page, free.key, ACCOUNT_MODELS_FIRST_REPORT);
  expect(record(free.id)?.accountId).toBe(CLAUDE_CREW_ACCOUNT);

  // On again from the keyboard: the rules apply, and the line is back.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Intelligence", exact: true }).click();
  await pressKey(toggle, "Space");
  await expect(toggle).toBeChecked();
  await expect(line.locator('[data-account-models="only"]')).toBeVisible();
  expect((await rules()).on).toBe(true);
  await page.keyboard.press("Escape");
  const again = await commission(page, titleOf("again"));
  await reported(page, again.key, ACCOUNT_MODELS_FIRST_REPORT);
  expect(record(again.id)?.accountId).toBe(OTHER.id);
});
