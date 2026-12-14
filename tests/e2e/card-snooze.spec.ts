import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { SHOWN_ENTRY, showCard, shownCard } from "./stack";
import { pressWindowKey } from "./windowKeys";

/**
 * FORK-440 (the captain: "snooze a card until later, get it out of the
 * stack ... and it comes back when due"): ⇧⌘S opens the time menu on the
 * shown card, 1 picks 1 hour, a right-click on the minus opens it too, ⌥⇧⌘M on an empty stack leaves it asleep,
 * and a start after its time brings it back on top.
 * Data: two first mate cards in a private home. Signal: the stage's entries
 * and the saved cards' put-aside and snooze fields. Hidden Electron with the
 * mock provider; no Mac-only resource, sign-in or real data. The app's clock
 * is not movable, so the time passes by a restart after the due time is
 * rewritten in the record, which releases a due card as the tick does.
 */

const DECISION = "Choose the launch window";
const NOTE = "The launch checklist is ready";

function saved(page: Page) {
  return page.evaluate(async () =>
    Object.fromEntries(
      (await window.infinitary.cards.list()).map((card) => [
        card.id,
        {
          minimized: card.minimized === true,
          snoozedUntil: card.snoozedUntil ?? null,
          priority: card.priority,
        },
      ]),
    ),
  );
}

test("⇧⌘S snoozes the shown card for an hour, and it returns on top once its time has passed", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-snooze-");
  const db = openDatabase(userDataDir);
  try {
    const store = new CardStore(db);
    store.upsert({
      id: "launch-choice",
      author: "firstmate",
      meta: "firstmate",
      title: DECISION,
      priority: 20,
      status: "ready",
      createdAt: Date.now(),
      body: "<p>Keep the launch and its review together.</p>",
      actions: [{ id: "go", label: "Use this window", default: true }],
    });
    store.upsert({
      id: "launch-note",
      author: "firstmate",
      meta: "firstmate",
      title: NOTE,
      priority: 20,
      status: "ready",
      createdAt: Date.now() + 1,
      body: "<p>Every item on the launch checklist has an owner.</p>",
      actions: [],
    });
  } finally {
    db.close();
  }

  const first = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { app, page } = first;
    await test.step("⇧⌘S opens the time menu and the 1 key picks 1 hour, which puts the card aside until then", async () => {
      await showCard(page, DECISION);
      const before = Date.now();
      await pressWindowKey(app, "s", ["meta", "shift"]);
      const menu = page.getByRole("menu", { name: "Snooze card until" });
      await expect(menu).toBeVisible();
      // Tonight is offered from 4:00 AM to 8:00 PM: three times then, two otherwise.
      const hour = new Date().getHours();
      await expect(menu.getByRole("menuitem")).toHaveCount(hour >= 4 && hour < 20 ? 3 : 2);
      await page.keyboard.press("1");
      await expect(shownCard(page, DECISION)).toBeHidden();
      await expect.poll(async () => (await saved(page))["launch-choice"]?.minimized).toBe(true);
      const until = (await saved(page))["launch-choice"]?.snoozedUntil as number;
      expect(until).toBeGreaterThanOrEqual(before + 3_600_000);
      expect(until).toBeLessThanOrEqual(Date.now() + 3_600_000);
    });

    await test.step("holding the minus for half a second opens the menu, and the release does not put the card aside", async () => {
      await showCard(page, NOTE);
      const minus = page.locator(`${SHOWN_ENTRY} [data-card-leave]`).first();
      await minus.hover();
      await page.mouse.down();
      const menu = page.getByRole("menu", { name: "Snooze card until" });
      await expect(menu).toBeVisible({ timeout: 3000 });
      await page.mouse.up();
      await expect(shownCard(page, NOTE)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    });

    await test.step("a right-click on the minus opens the same menu, and Esc closes it with the card still shown", async () => {
      await showCard(page, NOTE);
      await page.locator(`${SHOWN_ENTRY} [data-card-leave]`).first().click({ button: "right" });
      const menu = page.getByRole("menu", { name: "Snooze card until" });
      await expect(menu).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
      await expect(shownCard(page, NOTE)).toBeVisible();
    });

    await test.step("⌥⇧⌘M puts the other card aside and brings back only it, never the snoozed one", async () => {
      await showCard(page, NOTE);
      await pressWindowKey(app, "m", ["meta", "alt", "shift"]);
      await expect(page.locator(SHOWN_ENTRY)).toHaveCount(0);
      await pressWindowKey(app, "m", ["meta", "alt", "shift"]);
      await expect.poll(async () => (await saved(page))["launch-note"]?.minimized).toBe(false);
      const now = await saved(page);
      expect(now["launch-choice"]).toMatchObject({ minimized: true });
      expect(now["launch-choice"]?.snoozedUntil).not.toBeNull();
    });

    await test.step("a time picked from the menu a right-click opened snoozes that card", async () => {
      await showCard(page, NOTE);
      await page.locator(`${SHOWN_ENTRY} [data-card-leave]`).first().click({ button: "right" });
      const menu = page.getByRole("menu", { name: "Snooze card until" });
      await expect(menu).toBeVisible();
      await menu.getByRole("menuitem").first().click();
      await expect(shownCard(page, NOTE)).toBeHidden();
      await expect
        .poll(async () => (await saved(page))["launch-note"]?.snoozedUntil)
        .not.toBeNull();
    });
  } finally {
    await first.close();
  }

  // The hour passes: its time is rewritten into the past while the app is closed.
  const reopened = openDatabase(userDataDir);
  try {
    const store = new CardStore(reopened);
    const asleep = store.get("launch-choice");
    if (!asleep) throw new Error("the snoozed card was not saved");
    store.upsert({ ...asleep, snoozedUntil: Date.now() - 1000 });
  } finally {
    reopened.close();
  }

  const second = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { page } = second;
    await test.step("a start after its time brings the card back on top, no longer snoozed", async () => {
      await showCard(page, DECISION);
      const now = await saved(page);
      expect(now["launch-choice"]).toMatchObject({ minimized: false, snoozedUntil: null });
      expect(now["launch-choice"]?.priority).toBeGreaterThan(now["launch-note"]?.priority ?? 0);
    });
  } finally {
    await second.close();
  }
});
