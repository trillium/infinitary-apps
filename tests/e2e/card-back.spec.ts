import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { settingsSection } from "./settings";
import { showCard, shownCard, shownEntry } from "./stack";
import { commandSearch, focusOn, pressKey, pressWindowKey, typeInto } from "./windowKeys";

/**
 * The captain, 2026-12-23: "I need a command to go to the card that I just
 * interacted with. Something like card back". ⌥⌘B shows the last card used in
 * the window, answered, replied on, put aside or opened, and one earlier each
 * time (docs/keyboard.md, "Going back to a card"). Talon's words press this key.
 * Data: four first mate cards in a private home. Signal: the stage's shown
 * entry, the past card's chosen button and the saved cards' put-aside field.
 * Hidden Electron with the mock provider; no Mac-only resource, sign-in or
 * real data.
 */

const DAY = "Pick the launch day";
const PAYMENTS = "Which payments first?";
const COPY = "Approve the homepage copy";
const NOTE = "The staging site is up";

function seeded(): string {
  const userDataDir = scratchDir("infinitary-card-back-");
  const db = openDatabase(userDataDir);
  try {
    const store = new CardStore(db);
    const cards = [
      { id: "day", title: DAY, body: "<p>The release is ready. Which day should it go out?</p>" },
      { id: "payments", title: PAYMENTS, body: "<p>The first release takes one kind.</p>" },
      { id: "copy", title: COPY, body: "<p>The new headline is in the preview.</p>" },
      { id: "note", title: NOTE, body: "<p>Every page of the site loads on staging.</p>" },
    ];
    const choices: Record<string, { id: string; label: string; default?: true }[]> = {
      day: [
        { id: "friday", label: "Friday", default: true },
        { id: "monday", label: "Monday" },
      ],
      payments: [
        { id: "card", label: "Card", default: true },
        { id: "bank", label: "Bank" },
      ],
      copy: [{ id: "approve", label: "Approve", default: true }],
    };
    for (const [at, card] of cards.entries())
      store.upsert({
        ...card,
        author: "firstmate",
        meta: "firstmate",
        priority: 20,
        status: "ready",
        createdAt: Date.now() + at,
        actions: choices[card.id] ?? [],
      });
  } finally {
    db.close();
  }
  return userDataDir;
}

const minimized = (page: Page, id: string) =>
  page.evaluate(
    async (wanted) =>
      (await window.infinitary.cards.list()).find((card) => card.id === wanted)?.minimized === true,
    id,
  );

test("⌥⌘B goes back to the last card used, answered, replied on or put aside, until its switch is off", async () => {
  test.setTimeout(180_000);
  const { app, page, close } = await launchApp({
    userDataDir: seeded(),
    withMockProvider: true,
  });
  const back = () => pressWindowKey(app, "b", ["meta", "alt"]);
  const search = commandSearch(page);
  try {
    await test.step("with no card used yet the key does nothing, and command search says why", async () => {
      await showCard(page, DAY);
      await back();
      await expect(shownCard(page, DAY)).toBeVisible();
      await pressWindowKey(app, "k", ["meta"]);
      // Search lists a command that cannot run only for what is typed.
      await search.field.fill(m.commandCardsBack());
      await expect(search.row("cards.back").locator("[data-command-refusal]")).toHaveText(
        m.refuseNoCardToGoBackTo(),
      );
      await page.keyboard.press("Escape");
      await expect(search.dialog).toBeHidden();
    });

    await test.step("a card just answered comes back read-only with its choice, and Esc returns to the card it covered", async () => {
      await pressWindowKey(app, "1", ["meta"]);
      await expect(shownCard(page, PAYMENTS)).toBeVisible();
      await back();
      await expect(page.locator('[data-past-card="day"]')).toBeVisible();
      await expect(
        shownEntry(page).locator('[data-past-action="friday"][data-past-chosen]'),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(shownCard(page, PAYMENTS)).toBeVisible();
    });

    await test.step("a card with a reply begun comes back live, and the next press goes one card earlier", async () => {
      await showCard(page, COPY);
      await pressWindowKey(app, "l", ["meta", "shift"]);
      await typeInto(shownEntry(page).getByRole("textbox"), "Shorter headline, please");
      await pressWindowKey(app, "]", ["meta", "shift"]);
      await expect(shownCard(page, NOTE)).toBeVisible();
      await pressWindowKey(app, "]", ["meta", "shift"]);
      await expect(shownCard(page, PAYMENTS)).toBeVisible();

      await back();
      await expect(shownCard(page, COPY)).toBeVisible();
      await expect(shownEntry(page).getByRole("textbox")).toHaveValue("Shorter headline, please");
      await expect
        .poll(() =>
          shownEntry(page).evaluate((entry) => entry.contains(entry.ownerDocument.activeElement)),
        )
        .toBe(true);

      await back();
      await expect(page.locator('[data-past-card="day"]')).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await test.step("a card just put aside comes back to the stack", async () => {
      await showCard(page, NOTE);
      await pressWindowKey(app, "m", ["meta", "shift"]);
      await expect.poll(() => minimized(page, "note")).toBe(true);
      await expect(shownCard(page, NOTE)).toBeHidden();
      await back();
      await expect(shownCard(page, NOTE)).toBeVisible();
      await expect.poll(() => minimized(page, "note")).toBe(false);
    });

    await test.step("the switch starts on in Settings, Appearance, and turned off it stops the key and says so", async () => {
      await showCard(page, PAYMENTS);
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByRole("tab", { name: "Appearance", exact: true }).click();
      const toggle = settingsSection(page, "appearance").getByRole("switch", {
        name: m.settingsAppearanceCardBack(),
      });
      await expect(toggle).toHaveAttribute("aria-checked", "true");
      await focusOn(toggle);
      await pressKey(toggle, "Space");
      await expect(toggle).toHaveAttribute("aria-checked", "false");
      await page.keyboard.press("Escape");
      await expect(shownCard(page, PAYMENTS)).toBeVisible();

      await pressWindowKey(app, "k", ["meta"]);
      // Search lists a command that cannot run only for what is typed.
      await search.field.fill(m.commandCardsBack());
      await expect(search.row("cards.back").locator("[data-command-refusal]")).toHaveText(
        m.refuseCardBackIsOff(),
      );
      await page.keyboard.press("Escape");
      await expect(search.dialog).toBeHidden();
      await back();
      await expect(shownCard(page, PAYMENTS)).toBeVisible();
    });
  } finally {
    await close();
  }
});
