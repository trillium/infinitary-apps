import { expect, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { panelBody, panelElement } from "./frames";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { shownPanelCardBody } from "./panelCards";
import { hideRecord, recordCard, taskKeyLinks, taskKeyPart } from "./rails";
import { clickInBody, showCard, shownCard, shownEntry } from "./stack";
import { pressKey, runFromSearch } from "./windowKeys";

/**
 * A project's card (docs/fork_project-cards.md; FORK-1282's approved part 1): "having a card to go to
 * for the actual project would be great".
 *
 * - Promised result: a row of the Projects panel puts up the project's wide card with its counts
 *   and sections; Escape lets it go, after which a card command (Focus on this project) lands on the
 *   list; with the Project cards switch off the panel is gone.
 * - Data: a fresh home with four seeded tasks in Scratch, the one project there is: one running,
 *   one idle, one queued and one in the backlog, the queued task waiting on the running one. The key
 *   journey adds a crewmate's note about the running task, whose head draws that task's key.
 * - Window focus: the project pill shows with two projects, so the focus a card sets and Hide lets go is
 *   read in src/renderer/src/plugins/point/fork_openProject.test.ts, not here.
 * - Completion signal: the shown card is `projects/project:<id>` and its page holds the Working
 *   section with the running task's key.
 * - Platform prerequisites: none beyond the hermetic launcher.
 * - Shared resources: its own userData.
 */

const PANEL = "projects";
const NOTE_TITLE = "The first poster sheet is ready to check";

function seed(userDataDir: string, options: { note?: boolean } = {}) {
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true });
  const running = seedTask(tasks, {
    id: "poster-print",
    title: "Print the spring posters",
    status: "running",
  });
  seedTask(tasks, {
    id: "poster-layout",
    title: "Lay out the poster grid",
    status: "idle",
    outcome: "The grid holds twelve posters a sheet.",
  });
  seedTask(tasks, {
    id: "poster-ink",
    title: "Order more ink",
    status: "queued",
    blockedBy: ["poster-print"],
  });
  seedTask(tasks, {
    id: "poster-later",
    title: "Plan the autumn run",
    status: "queued",
    startPolicy: "on-request",
  });
  if (options.note) {
    new CardStore(db).upsert({
      id: "card-poster-print",
      taskId: running.id,
      author: "crewmate",
      priority: 30,
      title: NOTE_TITLE,
      meta: "crewmate 1",
      body: "<p>The colors match the proof.</p>",
      status: "ready",
      createdAt: Date.now(),
      actions: [],
    });
  }
  db.close();
  return running;
}

test("a row of the Projects panel puts up the project's card, and Escape lets it go", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-project-cards-");
  const running = seed(userDataDir);
  const app = await launchApp({ userDataDir, withMockProvider: true, projectCards: true });
  try {
    const { page } = app;
    await resizeWindow(app.app, page, { width: 1280, height: 900 });
    const dock = page.locator(`[data-side-panel="${PANEL}"]`);
    await dock.waitFor({ state: "attached", timeout: 30_000 });
    if ((await dock.getAttribute("data-side-panel-collapsed")) !== null)
      await dock.getByRole("button", { name: "Expand Projects" }).click();
    const row = panelBody(page, PANEL).locator("[data-project-stop]").first();
    await expect(row).toBeVisible({ timeout: 30_000 });
    await clickInBody(row);
    const entry = shownEntry(page).locator(`[data-panel-card^="${PANEL}/project:"]`);
    await expect(entry).toBeVisible({ timeout: 30_000 });
    const id = (await entry.getAttribute("data-panel-card"))?.split("/")[1] ?? "";
    const body = shownPanelCardBody(page, PANEL, id);
    for (const section of [
      "Waiting on you",
      "Working",
      "Holds work back",
      "Next",
      "Done in 7 days",
    ]) {
      await expect(body.getByRole("heading", { name: new RegExp(`^${section}`) })).toBeVisible();
    }
    await expect(body.locator('[data-project-section="working"]')).toContainText(running.key);
    await expect(body.locator('[data-project-count="open"] dd')).toHaveText("4");
    await expect(
      body.locator('[data-project-section="holds"]').getByText(`frees 1 task`),
    ).toBeVisible();
    // An arrow moves between the card's own controls.
    const stops = body.locator("[data-project-stop]");
    await pressKey(stops.first(), "ArrowDown");
    await expect(stops.nth(1)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(entry).toHaveCount(0);
    // With no card up, a card command lands on the list instead of doing nothing.
    // The frame still remembers the clicked row, so blur it or the check passes without the fallback.
    await row.evaluate((el) => (el as HTMLElement).blur());
    await runFromSearch(app.app, page, `panel:${PANEL}/focus`);
    await expect(row).toBeFocused();
  } finally {
    await app.close();
  }
});

test("the project part of a task key opens the card and its number part the task", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-project-key-");
  const running = seed(userDataDir, { note: true });
  const app = await launchApp({ userDataDir, withMockProvider: true, projectCards: true });
  try {
    const { page } = app;
    await resizeWindow(app.app, page, { width: 1280, height: 900 });
    // The project part opens a card only once the panel is declared, which follows the switch's read.
    await expect(panelElement(page, PANEL)).toBeAttached({ timeout: 30_000 });
    await showCard(page, NOTE_TITLE);
    const key = taskKeyLinks(
      shownCard(page, NOTE_TITLE).locator("[data-card-head] [data-card-key]"),
    );
    await expect(key).toHaveText([running.key]);
    await taskKeyPart(key, "number").click();
    await expect(recordCard(page)).toHaveAttribute("data-task-record", running.id);
    await hideRecord(page).click();
    await expect(recordCard(page)).toHaveCount(0);
    await taskKeyPart(key, "project").click();
    await expect(shownEntry(page).locator(`[data-panel-card^="${PANEL}/project:"]`)).toBeVisible();
  } finally {
    await app.close();
  }
});

test("with the Project cards switch off the panel is gone", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-project-cards-off-");
  seed(userDataDir);
  const app = await launchApp({ userDataDir, withMockProvider: true, projectCards: true });
  try {
    const { page } = app;
    await expect(panelElement(page, PANEL)).toBeAttached({ timeout: 30_000 });
    await page.evaluate(() => window.infinitary.settings.setProjectCards({ enabled: false }));
    await expect(panelElement(page, PANEL)).toHaveCount(0);
  } finally {
    await app.close();
  }
});
