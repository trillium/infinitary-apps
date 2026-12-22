import { expect, type Page, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { openDatabase } from "../../src/core/storage/db";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { REQUESTED_GO_LINES } from "../../src/core/tasks/taskStarts";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { launchSignedInClaude } from "./claudeAccount";
import { resizeWindow } from "./layout";
import { writeMockClaudeClient } from "./mockClaudeClient";
import { regionShot, windowShot } from "./pictures";
import { seedQuotaFixture } from "./quotaFixtures";
import { expandDock, nowFrame, nowRow } from "./rails";
import { minimizeForLegacyView } from "./stack";
import { setThemeViaSettings } from "./theme";
import { pressKey } from "./windowKeys";

/**
 * Intent: the approved pacing plan's card: while Claude is ahead of pace a
 * crewmate's follow-up waits and says why, Start starts it, Use it all until
 * and the Settings switch lift the wait.
 * @journey-area src/core/pace/
 */

const ACCOUNT = "acct_claude1";
const WEEK = 604_800_000;
/** A folder to keep pictures of the views in; unset in an ordinary run. */
const PICTURES = process.env.INFINITARY_PACE_PICTURES;

async function launchAhead(followups: readonly string[]) {
  const now = Date.now();
  const fixtureDir = seedQuotaFixture(scratchDir("pace-quota-"), {
    generatedAt: new Date(now).toISOString(),
    providers: [
      {
        provider: "claude",
        label: "Claude",
        accountId: ACCOUNT,
        accountLabel: "Personal Max",
        status: "ok",
        stale: false,
        windows: [
          {
            id: "seven_day",
            label: "weekly",
            percentRemaining: 38,
            pace: "ahead",
            resetText: "resets Mon",
            // 41% of the week is gone.
            resetsAtMs: now + Math.round(WEEK * 0.59),
            windowSeconds: WEEK / 1000,
          },
        ],
      },
    ],
  });
  const userDataDir = scratchDir("pace-data-");
  seedAccountStore(userDataDir, "anthropic-claude", ACCOUNT);
  seedAccountRegistry(userDataDir, [
    {
      id: ACCOUNT,
      providerId: "anthropic-claude",
      kind: "subscription_oauth",
      label: "Personal Max",
      enabled: true,
      createdAt: now,
    },
  ]);
  const db = openDatabase(userDataDir);
  new SettingsStore(db).setPaceRecord({ begins: now - 60_000, samples: [] });
  const tasks = new TaskService({ db });
  seedTask(tasks, { id: "origin", title: "Fix the harbour map export", status: "completed" });
  const keys: string[] = [];
  for (const [index, title] of followups.entries()) {
    const id = `follow-${index}`;
    tasks.fileFollowup({
      id,
      originId: "origin",
      title,
      goal: `${title} is done.`,
      prompt: "",
      why: "Noticed while fixing the export.",
    });
    // The state the first mate's start_now leaves a held follow-up in.
    tasks.updateFields(id, { startPolicy: "when-ready" }, "host");
    tasks.starts.recordGo(id, "firstmate", REQUESTED_GO_LINES.firstmate, false);
    keys.push(tasks.get(id)!.key!);
  }
  db.close();
  const app = await launchSignedInClaude(ACCOUNT, {
    withMockProvider: true,
    userDataDir,
    env: {
      INFINITARY_QUOTA_FIXTURE_DIR: fixtureDir,
      INFINITARY_CLAUDE_CLI: writeMockClaudeClient(scratchDir("pace-cli-")),
    },
  });
  await resizeWindow(app.app, app.page, { width: 1280, height: 900 });
  // The stand-in client cannot run the first mate's opening turn; its card
  // would cover the window.
  const problem = "Your first mate hit a problem";
  await expect
    .poll(
      () =>
        app.page.evaluate(async () =>
          (await window.infinitary.cards.list()).map((card) => card.title),
        ),
      { timeout: 60_000 },
    )
    .toContain(problem);
  await minimizeForLegacyView(app.page, problem);
  await expandDock(app.page, "now");
  return { app, keys };
}

const statusOf = (page: Page, id: string) =>
  page.evaluate(
    async (taskId) =>
      (await window.infinitary.tasks.board()).tasks.find((task) => task.id === taskId)?.status,
    id,
  );

const waitOf = (page: Page, id: string) =>
  page.evaluate(
    async (taskId) =>
      (await window.infinitary.tasks.board()).tasks.find((task) => task.id === taskId)?.queueWait
        ?.line,
    id,
  );

async function openPaceRow(page: Page) {
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("tab", { name: "Intelligence" }).click();
  const row = page.locator('[data-setting="weekly-pace"]');
  await row.scrollIntoViewIfNeeded();
  return row;
}

test("a held follow-up says why, starts on Start, and Use it all until releases the rest", async () => {
  test.setTimeout(180_000);
  const { app, keys } = await launchAhead(["Coil the mooring lines", "Clear the forward locker"]);
  try {
    const { page } = app;
    await expect.poll(() => waitOf(page, "follow-0")).toContain(m.taskQueueWaitPaceHold());
    await expect.poll(() => waitOf(page, "follow-1")).toContain(m.taskQueueWaitPaceHold());
    expect(await statusOf(page, "follow-0")).toBe("open");

    await nowFrame(page)
      .getByText("Backlog", { exact: false })
      .first()
      .click()
      .catch(() => {});
    await nowRow(page, keys[0]!).click();
    const start = page.getByRole("button", { name: "Start", exact: true });
    await expect(start).toBeVisible();
    if (PICTURES) await windowShot(page, `${PICTURES}-record.png`);
    await start.click();
    await expect.poll(() => statusOf(page, "follow-0"), { timeout: 30_000 }).toBe("active");
    expect(await statusOf(page, "follow-1")).toBe("open");

    const row = await openPaceRow(page);
    await expect(row).toContainText(m.settingsWeeklyPaceAhead({ used: 62, gone: 41 }));
    await expect(row).toContainText(m.settingsWeeklyPaceWaiting({ count: 1 }));
    if (PICTURES) {
      await windowShot(page, `${PICTURES}-settings.png`);
      await regionShot(row, `${PICTURES}-row-dark.png`);
      await setThemeViaSettings(page, "light");
      await page.getByRole("tab", { name: "Intelligence" }).click();
      await row.scrollIntoViewIfNeeded();
      await regionShot(row, `${PICTURES}-row-light.png`);
      await setThemeViaSettings(page, "dark");
      await page.getByRole("tab", { name: "Intelligence" }).click();
      await row.scrollIntoViewIfNeeded();
    }
    const until = new Date(Date.now() + 2 * 86_400_000);
    until.setMinutes(until.getMinutes() - until.getTimezoneOffset());
    await row.getByLabel(m.settingsWeeklyPaceUseAllLabel()).fill(until.toISOString().slice(0, 16));
    await row.getByLabel(m.settingsWeeklyPaceUseAllLabel()).press("Enter");
    await expect.poll(() => statusOf(page, "follow-1"), { timeout: 30_000 }).toBe("active");
  } finally {
    await app.app.close();
  }
});

test("turning Weekly pace off by keyboard starts the waiting follow-up", async () => {
  test.setTimeout(180_000);
  const { app } = await launchAhead(["Coil the mooring lines"]);
  try {
    const { page } = app;
    await expect.poll(() => waitOf(page, "follow-0")).toContain(m.taskQueueWaitPaceHold());
    const row = await openPaceRow(page);
    const toggle = row.getByRole("switch", { name: m.settingsWeeklyPaceTitle() });
    await expect(toggle).toBeChecked();
    await pressKey(toggle, "Space");
    await expect(toggle).not.toBeChecked();
    await expect.poll(() => statusOf(page, "follow-0"), { timeout: 30_000 }).toBe("active");
  } finally {
    await app.app.close();
  }
});
