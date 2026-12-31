import { cpSync } from "node:fs";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { HAT_COLOR_KEYS, HAT_SHAPE_KEYS, parseHatStyle } from "../../src/shared/hats";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody, cardBodyElement, cardBodySelector, frameSelectorIn, panelBody } from "./frames";
import { launchApp } from "./launch";
import { promptInput } from "./prompt";
import { ADD_PANEL_PROMPT_MARKER, installPanel } from "./scenarios/installPanel";
import { showCard } from "./stack";
import { commandSearch, focusOn, pressWindowKey, typeInto } from "./windowKeys";

/**
 * Cursorless hats inside a card's page (docs/hats.md, "Cards and panels";
 * FORK-25's plan, part 2): the window draws a hat over each word of
 * the card's frame, a word is taken by its hat inside the frame, and chuck
 * edits the card's text box through the frame's bridge. The words of a line
 * run across a bold word. An empty box of the card wears one hat, which takes
 * the caret into it (FORK-860, approved part empty-box-hats). Real window keys
 * (`pressWindowKey`), never `page.keyboard`, name each hat.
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
  frameSelector: string | null = cardBodySelector(CARD_TITLE),
): Promise<{ style: string; char: string } | null> {
  const found = await page.evaluate(
    ({ word, selector }) => {
      const frame = selector ? document.querySelector<HTMLElement>(selector) : null;
      const box = selector
        ? frame?.getBoundingClientRect()
        : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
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
    { word, selector: frameSelector },
  );
  const split = found.lastIndexOf("-");
  return split < 1 ? null : { style: found.slice(0, split), char: found.slice(split + 1) };
}

/** How many hats the overlay draws for a word anywhere in the window, in or out of a frame's box. */
function hatsOfWord(page: Page, word: string): Promise<number> {
  return page.evaluate(
    (w) => document.querySelectorAll(`[data-hats-overlay] [data-hat][data-hat-word="${w}"]`).length,
    word,
  );
}

/**
 * Hat mode reads the pages again and runs its keys against the hats that read
 * makes; until it lands, a page's hats drawn are its last read's, which can
 * name other words then (docs/hats.md, "Allocation"). So the hat is read only
 * once the overlay marks hat mode's hats frozen.
 */
async function pressHatOf(
  app: ElectronApplication,
  page: Page,
  word: string,
  frameSelector: string | null = cardBodySelector(CARD_TITLE),
): Promise<void> {
  await expect(page.locator("[data-hats-overlay]")).toHaveAttribute("data-hats-frozen", "");
  await expect
    .poll(async () => (await hatInFrame(page, word, frameSelector))?.char ?? "")
    .not.toBe("");
  await pressHat(app, await hatInFrame(page, word, frameSelector), word);
}

/** The window keys that name a hat: ⇧ with its colour and shape letters first, then its character. */
async function pressHat(
  app: ElectronApplication,
  hat: { style: string; char: string } | null,
  over: string,
): Promise<void> {
  const style = hat ? parseHatStyle(hat.style) : null;
  if (!hat || !style) throw new Error(`no hat over ${over}`);
  if (style.color !== "default") await pressWindowKey(app, HAT_COLOR_KEYS[style.color], ["shift"]);
  if (style.shape !== "default") await pressWindowKey(app, HAT_SHAPE_KEYS[style.shape], ["shift"]);
  await pressWindowKey(app, hat.char);
}

/** The hat that names the card's empty box with this label: its word is empty and it sits inside the box. */
async function hatOnEmptyCardBox(
  page: Page,
  label: string,
): Promise<{ style: string; char: string } | null> {
  const box = await cardBody(page, CARD_TITLE).getByLabel(label).boundingBox();
  if (!box) return null;
  const found = await page.evaluate((at) => {
    for (const hat of document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")) {
      if (hat.dataset.hatWord !== "") continue;
      const drawn = hat.getBoundingClientRect();
      if (
        drawn.left >= at.x &&
        drawn.right <= at.x + at.width &&
        drawn.top >= at.y - 12 &&
        drawn.bottom <= at.y + at.height
      )
        return hat.dataset.hat ?? "";
    }
    return "";
  }, box);
  const split = found.lastIndexOf("-");
  return split < 1 ? null : { style: found.slice(0, split), char: found.slice(split + 1) };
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

    await test.step("the secret box's value wears no hat and the text box's word is chucked by its hat", async () => {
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

    await test.step("a bring writes a word of the card, and a word of the window, into the card's box the caret is in", async () => {
      const box = cardBody(page, CARD_TITLE).getByLabel("File name");
      for (const [word, frameSelector] of [
        ["launch", cardBodySelector(CARD_TITLE)],
        ["export", null],
      ] as const) {
        await box.fill("");
        await focusOn(box);
        await runCommand(app, page, ...TAKE);
        await pressWindowKey(app, "b", ["control"]);
        await pressHatOf(app, page, word, frameSelector);
        await expect(box).toHaveValue(word);
      }
    });

    await test.step("an empty box of the card wears one hat on its name, and take puts the caret in it", async () => {
      const box = cardBody(page, CARD_TITLE).getByLabel("File name");
      await box.fill("");
      await focusOn(promptInput(page));
      await runCommand(app, page, ...TAKE);
      await expect(page.locator("[data-hats-overlay]")).toHaveAttribute("data-hats-frozen", "");
      await expect
        .poll(async () => (await hatOnEmptyCardBox(page, "File name"))?.char ?? "")
        .not.toBe("");
      await pressHat(app, await hatOnEmptyCardBox(page, "File name"), "the empty File name box");
      await expect(page.locator("[data-hats-status]")).toBeHidden();
      await expect(box).toBeFocused();
      await expect(box).toHaveValue("");
    });
  } finally {
    await close();
  }
});

test("with hats turned off a card's words wear none, and the take command is refused with the reason", async () => {
  test.setTimeout(120_000);
  const userDataDir = scratchDir("infinitary-frame-hats-off-");
  seedCard(userDataDir);
  const { app, page, close } = await launchApp({ userDataDir, withMockProvider: true });
  try {
    await showCard(page, CARD_TITLE);
    await expect(cardBody(page, CARD_TITLE).getByLabel("File name")).toBeVisible();
    await expect(page.locator("[data-hats-overlay] [data-hat]")).toHaveCount(0);
    const search = commandSearch(page);
    await pressWindowKey(app, "k", ["meta"]);
    await search.field.fill(TAKE[1]);
    await expect(search.row(TAKE[0])).toHaveAttribute("aria-selected", "true");
    await expect(search.row(TAKE[0])).toHaveAttribute("aria-disabled", "true");
    await expect(search.row(TAKE[0]).locator("[data-command-refusal]")).toHaveText(
      m.refuseCursorlessIsOff(),
    );
    await pressWindowKey(app, "Escape");
    await expect(search.dialog).toHaveCount(0);
    await expect(page.locator("[data-hats-overlay] [data-hat]")).toHaveCount(0);
  } finally {
    await close();
  }
});

const PANEL_ID = "hats-list";
const PANEL_FRAME = frameSelectorIn(`[data-side-panel="${PANEL_ID}"]`);

test("hats sit over a panel's words, follow a scroll inside the panel, and take a word there", async () => {
  test.setTimeout(180_000);
  const source = join(scratchDir("infinitary-panel-hats-source-"), "hats-list");
  cpSync(join(process.cwd(), "tests/fixtures/frame-realm/hats"), source, { recursive: true });
  const { app, page, close } = await launchApp({
    scenarios: [installPanel],
    withMockProvider: true,
    hats: true,
  });
  try {
    const input = promptInput(page);
    await input.fill(`${ADD_PANEL_PROMPT_MARKER}${source}`);
    await input.press("Enter");
    await page.getByRole("button", { name: "Add it", exact: true }).click({ timeout: 30_000 });
    const frame = panelBody(page, PANEL_ID);
    await expect(frame.locator("[data-hats-list]")).toBeVisible({ timeout: 30_000 });

    await test.step("the panel's first rows wear hats and a row past the fold does not", async () => {
      await expect
        .poll(async () => (await hatInFrame(page, "apricot", PANEL_FRAME))?.char ?? "")
        .not.toBe("");
      expect(await hatsOfWord(page, "zucchini")).toBe(0);
    });

    await test.step("a scroll inside the panel moves the hats to the words now showing", async () => {
      await frame.locator("[data-hats-list]").evaluate((list) => {
        list.scrollTop = list.scrollHeight;
      });
      await expect
        .poll(async () => (await hatInFrame(page, "zucchini", PANEL_FRAME))?.char ?? "")
        .not.toBe("");
      expect(await hatsOfWord(page, "apricot")).toBe(0);
    });

    await test.step("a word of the panel is taken by its hat and selected in the panel", async () => {
      await runCommand(app, page, ...TAKE);
      await pressHatOf(app, page, "zucchini", PANEL_FRAME);
      await expect
        .poll(() => frame.locator("body").evaluate(() => String(getSelection())))
        .toBe("zucchini");
    });
  } finally {
    await close();
  }
});
