import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { MAXIMIZE_LABEL, RESTORE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import type { Card } from "../../src/shared/cards";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { cardReply, showCard, shownEntry } from "./stack";
import { pressWindowKey } from "./windowKeys";

// Moved from card-maximize.spec.ts, whole, so upstream's spec keeps no fork lines for it (docs/testing/fork_pathway-check.md).

const READ = "Compare the two launch plans";
const PARTS = 24;

function card(id: string, title: string, priority: number): Card {
  return {
    id,
    author: "firstmate",
    meta: "firstmate",
    priority,
    title,
    body:
      `<p>I recommend the second plan: it keeps billing and login in one release.</p>` +
      `<fieldset><legend>Which plan should ship?</legend>` +
      `<label><input type="radio" name="plan" value="one"> Ship Tuesday</label>` +
      `<label><input type="radio" name="plan" value="two"> Wait a week</label>` +
      `<label><input type="radio" name="plan" value="else" data-inf-write-in> Something else</label></fieldset>` +
      Array.from(
        { length: PARTS },
        (_, n) =>
          `<p data-part="${n + 1}">Part ${n + 1}. The first plan ships the login fix on Tuesday, and the second waits a week for the billing review so both land together.</p>`,
      ).join(""),
    status: "ready",
    createdAt: Date.now(),
    actions: [
      { id: "later", label: "Save for later", variant: "secondary" },
      { id: "go", label: "Approve", variant: "primary", default: true },
    ],
  };
}

const sizeControl = (page: Page, label: string) =>
  shownEntry(page).getByRole("button", { name: label, exact: true });

// FORK-1519's approved plan, part chat-beside: a maximized card that takes replies opens its
// thread column before any message while it keeps 800 px beside the thread.
test("a maximized card opens its thread column before any message, and Collapse thread and a narrow window put the field back at its foot", async () => {
  test.setTimeout(150_000);
  const userDataDir = scratchDir("infinitary-card-chat-beside-");
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert(card("card-read", READ, 30));
  } finally {
    db.close();
  }
  const launched = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { app, page } = launched;
    await resizeWindow(app, page, { width: 1400, height: 900 });
    await showCard(page, READ);
    const entry = shownEntry(page);
    const slot = entry.locator("[data-card-reply-slot]");
    const footField = entry.locator("section [data-card-reply]");
    const field = cardReply(page).field;

    await test.step("an ordinary card keeps its field at its foot", async () => {
      await expect(slot).toHaveCount(0);
      await expect(footField).toHaveCount(1);
    });

    await test.step("maximized, the thread column opens empty with the field and the choices in it", async () => {
      await sizeControl(page, MAXIMIZE_LABEL).click();
      await expect(slot).toBeVisible();
      await expect(entry.locator("[data-card-thread]")).toBeVisible();
      await expect(footField).toHaveCount(0);
      await expect(slot.locator("[data-card-reply]")).toHaveCount(1);
      await expect(
        slot.locator("[data-card-actions]").getByRole("button", { name: "Approve" }),
      ).toBeVisible();
      await expect(entry.locator("section [data-card-actions]")).toHaveCount(0);
    });

    await test.step("Go to the card's reply lands in the side field", async () => {
      await pressWindowKey(app, "l", ["meta", "shift"]);
      await expect(field).toBeFocused();
      await expect(slot.locator("[data-card-reply] textarea")).toBeFocused();
    });

    await test.step("Collapse thread puts the field at the card's foot, and the same key opens it again", async () => {
      await field.fill("a draft that waits");
      await pressWindowKey(app, "\\", ["meta"]);
      await expect(slot).toHaveCount(0);
      await expect(footField).toHaveCount(1);
      await expect(field).toHaveValue("a draft that waits");
      await pressWindowKey(app, "\\", ["meta"]);
      await expect(slot).toBeVisible();
      await expect(field).toHaveValue("a draft that waits");
    });

    await test.step("Collapse thread from its head, with no field focus, puts the caret in the foot field", async () => {
      await entry.locator("[data-thread-collapse]").click();
      await expect(footField).toHaveCount(1);
      await expect(field).toBeFocused();
      await pressWindowKey(app, "\\", ["meta"]);
      await expect(slot).toBeVisible();
      await expect(slot.locator("[data-card-reply] textarea")).toBeFocused();
    });

    await test.step("a window under 1,192 px keeps the field at the foot", async () => {
      await resizeWindow(app, page, { width: 1100, height: 900 });
      await expect(slot).toHaveCount(0);
      await expect(footField).toHaveCount(1);
      await resizeWindow(app, page, { width: 1400, height: 900 });
      await expect(slot).toBeVisible();
    });

    await test.step("Restore gives the ordinary card back", async () => {
      await sizeControl(page, RESTORE_LABEL).click();
      await expect(slot).toHaveCount(0);
      await expect(footField).toHaveCount(1);
    });
  } finally {
    await launched.close();
  }
});
