import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { HAT_COLOR_KEYS, HAT_SHAPE_KEYS, parseHatStyle } from "../../src/shared/hats";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody, cardBodyElement, cardBodySelector } from "./frames";
import { launchApp } from "./launch";
import { promptInput } from "./prompt";
import { showCard } from "./stack";
import { commandSearch, pressWindowKey, typeInto } from "./windowKeys";

/**
 * Cursorless hats inside a card's page (docs/hats.md, "Cards and panels";
 * FORK-25's plan, part 2): the window draws a hat over each word of
 * the card's frame, a word is taken by its hat inside the frame, and chuck
 * edits the card's text box through the frame's bridge. The words of a line
 * run across a bold word. Real window keys (`pressWindowKey`), never
 * `page.keyboard`, name each hat.
 */

const CARD_TITLE = "Choose the export name";

function seedCard(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert({
      id: "card-frame-hats",
      author: "firstmate",
      meta: "firstmate",
      title: CARD_TITLE,
      body: `<ul><li>Ship the <b>engine</b> release today</li></ul><button type="button" data-inf-draft="drafted words">Draft it</button><input type="text" name="file" aria-label="File name" value="remove this word"><input type="password" name="secret" aria-label="Secret" value="hunter two">`,
      actions: [{ id: "approve", label: "Approve", variant: "primary", default: true }],
      priority: 30,
      status: "ready",
      createdAt: Date.now(),
    });
  } finally {
    db.close();
  }
}

const TAKE = ["hats.take", "take a word by its hat"] as const;

async function runCommand(
  app: ElectronApplication,
  page: Page,
  id: string,
  words: string,
): Promise<void> {
  const search = commandSearch(page);
  await pressWindowKey(app, "k", ["meta"]);
  await search.field.fill(words);
  await expect(search.row(id)).toHaveAttribute("aria-selected", "true");
  await pressWindowKey(app, "Enter");
  await expect(search.dialog).toHaveCount(0);
}

/** The hat over a word in the card's frame: a hat drawn inside the frame's box (a first line's hat may sit a few pixels above its top edge), read from where it is drawn. */
async function hatInFrame(
  page: Page,
  word: string,
): Promise<{ style: string; char: string } | null> {
  const found = await page.evaluate(
    ({ word, selector }) => {
      const frame = document.querySelector<HTMLElement>(selector);
      const box = frame?.getBoundingClientRect();
      if (!box) return "";
      for (const hat of document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")) {
        if (hat.dataset.hatWord !== word) continue;
        const at = hat.getBoundingClientRect();
        if (
          at.left >= box.left &&
          at.right <= box.right &&
          at.top >= box.top - 12 &&
          at.bottom <= box.bottom
        )
          return hat.dataset.hat ?? "";
      }
      return "";
    },
    { word, selector: cardBodySelector(CARD_TITLE) },
  );
  const split = found.lastIndexOf("-");
  return split < 1 ? null : { style: found.slice(0, split), char: found.slice(split + 1) };
}

async function pressHatOf(app: ElectronApplication, page: Page, word: string): Promise<void> {
  await expect.poll(async () => (await hatInFrame(page, word))?.char ?? "").not.toBe("");
  const hat = await hatInFrame(page, word);
  const style = hat ? parseHatStyle(hat.style) : null;
  if (!hat || !style) throw new Error(`no hat over ${word}`);
  if (style.color !== "default") await pressWindowKey(app, HAT_COLOR_KEYS[style.color], ["shift"]);
  if (style.shape !== "default") await pressWindowKey(app, HAT_SHAPE_KEYS[style.shape], ["shift"]);
  await pressWindowKey(app, hat.char);
}

test("hats sit over the words of a card's page, take selects a word in it, and chuck edits its text box", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-frame-hats-");
  seedCard(userDataDir);
  const { app, page, close } = await launchApp({ userDataDir, withMockProvider: true, hats: true });
  try {
    await showCard(page, CARD_TITLE);
    await expect(cardBodyElement(page, CARD_TITLE)).toBeVisible();

    await test.step("a hat sits over a word that comes after a bold word, in the same line", async () => {
      await expect.poll(async () => (await hatInFrame(page, "release"))?.char ?? "").not.toBe("");
      await expect.poll(async () => (await hatInFrame(page, "engine"))?.char ?? "").not.toBe("");
    });

    await test.step("a word of the card is taken by its hat and is selected inside the card", async () => {
      await runCommand(app, page, ...TAKE);
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      await pressHatOf(app, page, "release");
      await expect(page.locator("[data-hats-status]")).toBeHidden();
      await expect
        .poll(() =>
          cardBody(page, CARD_TITLE)
            .locator("body")
            .evaluate(() => String(getSelection())),
        )
        .toBe("release");
    });

    await test.step("a hat follows a button in the card, which drafts its words into the message box", async () => {
      await runCommand(app, page, ...TAKE);
      await pressWindowKey(app, "o", ["control"]);
      await pressHatOf(app, page, "Draft");
      await expect(promptInput(page)).toHaveValue(/drafted words/);
    });

    await test.step("hats follow the card's page when it changes by itself", async () => {
      await cardBody(page, CARD_TITLE)
        .locator("li")
        .evaluate((item) => {
          item.textContent = "Ship the launch today";
        });
      await expect.poll(async () => (await hatInFrame(page, "launch"))?.char ?? "").not.toBe("");
      expect(await hatInFrame(page, "release")).toBeNull();
    });

    await test.step("the secret box wears no hat and the text box's word is chucked by its hat", async () => {
      await expect.poll(async () => (await hatInFrame(page, "this"))?.char ?? "").not.toBe("");
      expect(await hatInFrame(page, "hunter")).toBeNull();
      await promptInput(page).fill("");
      await runCommand(app, page, ...TAKE);
      await pressWindowKey(app, "x", ["control"]);
      await pressHatOf(app, page, "this");
      await expect(cardBody(page, CARD_TITLE).getByLabel("File name")).toHaveValue("remove word");
      await expect(cardBody(page, CARD_TITLE).getByLabel("Secret")).toHaveValue("hunter two");
    });

    await test.step("a changed word leaves the caret in the card's box, so typing goes on there", async () => {
      await runCommand(app, page, ...TAKE);
      await pressWindowKey(app, "g", ["control"]);
      await pressHatOf(app, page, "word");
      await typeInto(cardBody(page, CARD_TITLE).getByLabel("File name"), "ok");
      await expect(cardBody(page, CARD_TITLE).getByLabel("File name")).toHaveValue("remove ok");
    });
  } finally {
    await close();
  }
});
