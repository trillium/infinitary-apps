import { claimLink } from "@core/devices/dial";
import { expect, type Page, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { minimizeForLegacyView, showCard, shownCard } from "./stack";
import { commandSearch, pressWindowKey, runFromSearch } from "./windowKeys";

/**
 * INA-174's ask - "a button to send this card to the forefront of the
 * desktop app and vice versa. Any active card" - on the computer's arrival
 * half: a card sent to the computer is the shown card afterwards, whether
 * another card was in front, it was put aside or the list view was open.
 * The e2e launch posts no notification, so only the in-window arrival runs.
 */
const CARDS = [
  { id: "arrive-a", title: "Choose the launch window" },
  { id: "arrive-b", title: "Pick the release name" },
] as const;

function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    const tasks = new TaskService({ db, strict: true });
    const cards = new CardStore(db);
    CARDS.forEach((card, index) => {
      const task = seedTask(tasks, { id: `task-${card.id}`, title: card.title, status: "idle" });
      cards.upsert({
        id: card.id,
        taskId: task.id,
        author: "firstmate",
        meta: "firstmate",
        title: card.title,
        priority: 20,
        status: "ready",
        createdAt: Date.now() - (CARDS.length - index) * 600_000,
        body: `<p>${card.title}</p>`,
        actions: [{ id: "go", label: "Go ahead", default: true }],
      });
    });
  } finally {
    db.close();
  }
}

const sendToComputer = (page: Page, id: string) =>
  page.evaluate((cardId) => window.infinitary.cards.sendForward(cardId, "computer"), id);

async function pairPhone(page: Page): Promise<void> {
  const { link } = await page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));
  await claimLink(link, { kind: "mac", name: "Kun's iPhone", system: "ios" });
}

test("a card sent to the computer comes to the front over the card in front", async () => {
  test.setTimeout(150_000);
  const userDataDir = scratchDir("infinitary-arrival-");
  seed(userDataDir);
  const app = await launchApp({ userDataDir });
  try {
    const { page } = app;
    await pairPhone(page);
    await showCard(page, CARDS[1].title);
    await expect(shownCard(page, CARDS[0].title)).toHaveCount(0);
    // The phone's press arrives as the request the phone makes: a view asks for the computer.
    const answer = await sendToComputer(page, CARDS[0].id);
    expect(answer).not.toHaveProperty("refusal");
    await expect(shownCard(page, CARDS[0].title)).toBeVisible();
    await expect(shownCard(page, CARDS[1].title)).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("a put-aside card sent to the computer returns to the front, in the list view too", async () => {
  test.setTimeout(150_000);
  const userDataDir = scratchDir("infinitary-arrival-aside-");
  seed(userDataDir);
  const app = await launchApp({ userDataDir });
  try {
    const { page } = app;
    await pairPhone(page);
    await showCard(page, CARDS[0].title);
    await minimizeForLegacyView(page, CARDS[0].title);
    expect(await sendToComputer(page, CARDS[0].id)).not.toHaveProperty("refusal");
    await expect(shownCard(page, CARDS[0].title)).toBeVisible();

    await page.locator('[data-card-view-switch="list"] button').click();
    await expect(page.locator("[data-card-list-resting]")).toBeVisible();
    await expect(shownCard(page, CARDS[0].title)).toHaveCount(0);
    expect(await sendToComputer(page, CARDS[0].id)).not.toHaveProperty("refusal");
    await expect(shownCard(page, CARDS[0].title)).toBeVisible();
  } finally {
    await app.close();
  }
});

test("the show-on-phone command refuses with no phone paired and sends once one is", async () => {
  test.setTimeout(150_000);
  const userDataDir = scratchDir("infinitary-arrival-command-");
  seed(userDataDir);
  const app = await launchApp({ userDataDir });
  try {
    const { page } = app;
    await showCard(page, CARDS[0].title);
    // The search lists the command with the reason it cannot run, and Enter on it runs nothing.
    const search = commandSearch(page);
    await pressWindowKey(app.app, "k", ["meta"]);
    await expect(search.row("cards.show-on-phone")).toContainText(m.refuseNoPhoneIsPaired());
    await page.keyboard.press("Escape");
    await expect(search.dialog).toHaveCount(0);

    await pairPhone(page);
    const button = page.locator("[data-card-send-forward]");
    await expect(button).toHaveCount(1);
    await runFromSearch(app.app, page, "cards.show-on-phone");
    await expect(button).toHaveAttribute("data-card-send-forward", "sent");
  } finally {
    await app.close();
  }
});
