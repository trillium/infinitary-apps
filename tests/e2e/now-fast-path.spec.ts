import { expect, type Page, test } from "@playwright/test";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { fastPathActionLabel } from "../../src/shared/taskFastPath";
import { scratchDir } from "../helpers/scratchDirs";
import { leaveSettings } from "./handoverCards";
import { launchApp } from "./launch";
import { promptInput } from "./prompt";
import { expandDock, nowFrame, nowRow, openGroup } from "./rails";
import { focusedRegion, regionAfter } from "./windowKeys";

/**
 * The captain's Fast path (FORK-1268, "a Fast path press puts a task's heavy
 * runs first in every line"), used by keys: → from a focused Tasks row
 * reaches Start, then Fast path; Enter writes priority 0 and the button reads
 * Leave fast path; Enter again puts the priority back. Turned off in
 * Settings, Appearance, the row offers no Fast path while its pin stays.
 *
 * Data: one backlog task on request at High. Completion: the task's own
 * record (`tasks.detail`) reads its priority.
 */

function seeded(): string {
  const userDataDir = scratchDir("infinitary-now-fast-path-");
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true, now: () => Date.now() - 60_000 });
  seedTask(tasks, {
    id: "fp-first",
    title: "Chart the harbour",
    intent: { goal: "Chart the harbour.", userWords: "Chart the harbour." },
    startPolicy: "on-request",
    status: "queued",
  });
  tasks.updateFields("fp-first", { priority: 1 }, "host");
  db.close();
  return userDataDir;
}

const priorityOf = (page: Page, id: string) =>
  page.evaluate(
    (taskId) => window.infinitary.tasks.detail(taskId).then((task) => task.priority),
    id,
  );

test("a row's Fast path writes priority 0 by keys, leaving restores it, and the Settings switch hides it", async () => {
  test.setTimeout(180_000);
  const { app, page, close } = await launchApp({ userDataDir: seeded(), withMockProvider: true });
  try {
    const { key } = await page.evaluate(() => window.infinitary.tasks.detail("fp-first"));
    const list = nowFrame(page);
    const fastPath = list.locator('[data-now-fast-path="fp-first"]');
    const focused = (selector: string) => list.locator(`${selector}:focus`);
    await expandDock(page, "now");
    await openGroup(page, "backlog");
    await expect(nowRow(page, key)).toBeVisible();

    await test.step("→ reaches Start, → Fast path, Enter puts the task at Urgent", async () => {
      await promptInput(page).click();
      let region = await focusedRegion(page);
      while (region !== "panel:now") region = await regionAfter(app, page, region, "F6");
      await page.keyboard.press("ArrowDown");
      await expect(focused('[data-now-row="fp-first"]')).toHaveCount(1);
      await expect(fastPath).toHaveAccessibleName(fastPathActionLabel(false, key));
      await page.keyboard.press("ArrowRight");
      await expect(focused('[data-now-start="fp-first"]')).toHaveCount(1);
      await page.keyboard.press("ArrowRight");
      await expect(focused('[data-now-fast-path="fp-first"]')).toHaveCount(1);
      await page.keyboard.press("Enter");
      await expect.poll(() => priorityOf(page, "fp-first")).toBe(0);
      await expect(fastPath).toHaveAccessibleName(fastPathActionLabel(true, key));
      await expect(fastPath).toHaveAttribute("aria-pressed", "true");
    });

    await test.step("Enter on Leave fast path puts the priority back", async () => {
      await page.keyboard.press("Enter");
      await expect.poll(() => priorityOf(page, "fp-first")).toBe(1);
      await expect(fastPath).toHaveAccessibleName(fastPathActionLabel(false, key));
    });

    await test.step("turned off in Appearance, the row keeps its pin and offers no Fast path", async () => {
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByRole("tab", { name: "Appearance", exact: true }).click();
      const presses = page.locator('[data-setting="fast-path-presses"]').getByRole("switch");
      await expect(presses).toHaveAttribute("aria-checked", "true");
      await presses.click();
      await expect(presses).toHaveAttribute("aria-checked", "false");
      await leaveSettings(page);
      await expect(nowRow(page, key)).toBeVisible();
      await expect(fastPath).toHaveCount(0);
      await expect(list.locator('[data-now-pin="fp-first"]')).toHaveCount(1);
      expect(await priorityOf(page, "fp-first")).toBe(1);
    });
  } finally {
    await close();
  }
});
