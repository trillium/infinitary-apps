import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import {
  HAT_COLOR_KEYS,
  HAT_SHAPE_KEYS,
  HATS_LINE_HEIGHT_MARK,
  parseHatStyle,
} from "../../src/shared/hats";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody } from "./frames";
import { launchApp } from "./launch";
import { readInMain } from "./mainProcess";
import { promptInput } from "./prompt";
import { cardReply, showCard } from "./stack";
import { MAC_ONLY_TAG } from "./tags";
import {
  commandSearch,
  focusOn,
  frameHoldsWindowFocus,
  pressKey,
  pressWindowKey,
} from "./windowKeys";

/**
 * Cursorless hats (docs/hats.md; FORK-25's plan card): on from the start, Settings →
 * Keyboard turns the Cursorless switch off and on, and a hat over a letter of each
 * word the window shows, a Show or hide hats command that leaves Cursorless
 * on, Line height for hats, which spaces the window's lines so a hat sits
 * above its word (FORK-910), and hat mode, where a hat's keys take, copy,
 * bring, follow, chuck or change a word. Every key is a real window key (`pressWindowKey`) under the
 * default Vim preset, never `page.keyboard`.
 */

const CARD_TITLE = "Name the export file";

/**
 * The button the hat-mode steps bring, chuck and follow: the seeded card's
 * fifth choice, which keeps its hats, since the four choices ⌘1 to ⌘4 press
 * wear none (docs/hats.md, "Where hats are left out").
 */
const BUTTON_WORD = "Approve";

/** Seeds the card both journeys show, with Approve as its fifth choice. */
function seedHatsCard(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert({
      id: "card-hats-frame",
      author: "firstmate",
      meta: "firstmate",
      title: CARD_TITLE,
      body: `<p>Which name should the file take?</p><input type="text" name="file" aria-label="File name">`,
      actions: [
        { id: "approve", label: BUTTON_WORD, variant: "primary" },
        { id: "hold", label: "Hold" },
        { id: "later", label: "Later" },
        { id: "skip", label: "Skip" },
        { id: "wait", label: "Wait", default: true },
      ],
      priority: 30,
      status: "ready",
      createdAt: Date.now(),
    });
  } finally {
    db.close();
  }
}

// Both commands have a key only on a Mac, so they run from command search everywhere.
const TOGGLE = ["hats.toggle", "show or hide hats"] as const;
const TAKE = ["hats.take", "take a word by its hat"] as const;
const LINE_HEIGHT = ["hats.line-height", "line height for hats"] as const;
/** Runs a command by typing its words into command search, which narrows the list to it. */
async function runCommand(
  app: ElectronApplication,
  page: Page,
  id: string,
  words: string,
): Promise<void> {
  const search = commandSearch(page);
  await pressWindowKey(app, "k", ["meta"]);
  await search.field.fill(words);
  await expect(search.row(id)).toBeVisible();
  await expect(search.row(id)).toHaveAttribute("aria-selected", "true");
  await pressWindowKey(app, "Enter");
  await expect(search.dialog).toHaveCount(0);
}

const hats = (page: Page) => page.locator("[data-hats-overlay] [data-hat]");

type Found = { style: string; char: string; word: string };

/** The hat over a word, read from where it is drawn: in the main message, or on a button. */
async function hatOver(
  page: Page,
  word: string,
  where: "message" | "button",
): Promise<Found | null> {
  const found = await page.evaluate(
    ({ word, where }) => {
      const field = document.querySelector<HTMLElement>("[data-composer-field]");
      const box = field?.getBoundingClientRect();
      for (const hat of document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")) {
        if (hat.dataset.hatWord !== word) continue;
        const at = hat.getBoundingClientRect();
        const x = at.left + at.width / 2;
        const y = at.bottom + 4;
        if (where === "message") {
          if (box && at.left >= box.left && at.right <= box.right && at.top >= box.top - 12)
            return hat.dataset.hat ?? "";
        } else if (document.elementFromPoint(x, y)?.closest("button, a[href], [role='button']")) {
          return hat.dataset.hat ?? "";
        }
      }
      return "";
    },
    { word, where },
  );
  const split = found.lastIndexOf("-");
  if (split < 1) return null;
  return { style: found.slice(0, split), char: found.slice(split + 1), word };
}

/** The window keys that name a hat: its character alone when grey, else ⇧ with each colour and shape letter first. */
async function pressHat(app: ElectronApplication, hat: Found): Promise<void> {
  const style = parseHatStyle(hat.style);
  if (!style) throw new Error(`unknown hat style ${hat.style}`);
  if (style.color !== "default") await pressWindowKey(app, HAT_COLOR_KEYS[style.color], ["shift"]);
  if (style.shape !== "default") await pressWindowKey(app, HAT_SHAPE_KEYS[style.shape], ["shift"]);
  await pressWindowKey(app, hat.char);
}

/**
 * Hat mode places the window's hats again once the card's page answers its
 * fresh read, and its keys meet that placement (docs/hats.md, "Allocation"),
 * so a hat is read only once the overlay marks hat mode's hats frozen.
 */
async function untilHat(page: Page, word: string, where: "message" | "button"): Promise<Found> {
  await expect(page.locator("[data-hats-overlay]")).toHaveAttribute("data-hats-frozen", "");
  await expect.poll(async () => (await hatOver(page, word, where))?.char ?? "").not.toBe("");
  const hat = await hatOver(page, word, where);
  if (!hat) throw new Error(`no hat over ${word}`);
  return hat;
}

/** The hat over the empty message box, which names the box itself: its word is empty and it sits on the box's hint. */
async function hatOnEmptyMessageBox(page: Page): Promise<Found | null> {
  const found = await page.evaluate(() => {
    // The card's reply box is a composer field too, so the main message is named by its own name.
    const box = document
      .querySelector<HTMLElement>('[name="task-prompt"]')
      ?.getBoundingClientRect();
    if (!box) return "";
    for (const hat of document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")) {
      if (hat.dataset.hatWord !== "") continue;
      const at = hat.getBoundingClientRect();
      if (at.left >= box.left && at.right <= box.right && at.top >= box.top - 12)
        return hat.dataset.hat ?? "";
    }
    return "";
  });
  const split = found.lastIndexOf("-");
  return split < 1
    ? null
    : { style: found.slice(0, split), char: found.slice(split + 1), word: "" };
}

const selected = (page: Page) =>
  promptInput(page).evaluate((field) => {
    const input = field as HTMLTextAreaElement;
    return input.value.slice(input.selectionStart, input.selectionEnd);
  });

test("hats are on from the start, Settings turns them off and on, and they name words by real keys", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-hats-");
  seedHatsCard(userDataDir);
  const { app, page, close } = await launchApp({ userDataDir, withMockProvider: true, hats: true });
  try {
    await showCard(page, CARD_TITLE);
    await test.step("start with hats drawn over the message's words, as the Cursorless switch ships on", async () => {
      await promptInput(page).fill("alpha beta gamma");
      await expect.poll(() => hats(page).count()).toBeGreaterThan(0);
    });

    await test.step("turn Cursorless off in Settings, Keyboard: no hats, then turn it on again and pick Balanced hat stability", async () => {
      await pressWindowKey(app, "k", ["meta"]);
      const search = commandSearch(page);
      await search.field.fill("keyboard");
      await pressWindowKey(app, "Enter");
      const row = page.locator('[data-setting="cursorless"]');
      await expect(row).toBeVisible();
      await expect(row.getByRole("switch")).toBeChecked();
      await row.getByRole("switch").click();
      await expect(hats(page)).toHaveCount(0);
      await expect(row.getByRole("switch")).not.toBeChecked();
      // While off, Take a word by its hat answers with a refusal and starts no hat mode.
      await pressWindowKey(app, "k", ["meta"]);
      await search.field.fill(TAKE[1]);
      await expect(search.row(TAKE[0])).toHaveAttribute("aria-selected", "true");
      await pressWindowKey(app, "Enter");
      await expect(page.locator("[data-hats-status]")).toHaveCount(0);
      if (await search.dialog.count()) await pressWindowKey(app, "Escape");
      await expect(search.dialog).toHaveCount(0);
      await row.getByRole("switch").click();
      await expect.poll(() => hats(page).count()).toBeGreaterThan(0);
      // FORK-909: hat stability starts at Greedy, as the captain likes it; the scroll step below is about
      // VS Code's Balanced, under which a word keeps its hat, so it is picked here and Greedy comes back after it.
      const stability = page.locator('[data-setting="cursorless-stability"]').getByRole("combobox");
      await expect(stability).toHaveValue("greedy");
      await stability.selectOption("balanced");
      await expect(stability).toHaveValue("balanced");
    });

    await test.step("Line height for hats spaces the lines while hats show, and its switch and command turn it off and on by keys", async () => {
      const row = page.locator('[data-setting="cursorless-line-height"]');
      const toggle = row.getByRole("switch");
      const spaced = () =>
        page.evaluate((mark) => document.documentElement.hasAttribute(mark), HATS_LINE_HEIGHT_MARK);
      const leading = () =>
        row.evaluate((el) => Number.parseFloat(getComputedStyle(el).lineHeight));
      await expect(toggle).toBeChecked();
      await expect.poll(spaced).toBe(true);
      const roomy = await leading();
      await pressKey(toggle, "Space");
      await expect(toggle).not.toBeChecked();
      await expect.poll(spaced).toBe(false);
      expect(await leading()).toBeLessThan(roomy);
      await runCommand(app, page, ...LINE_HEIGHT);
      await expect(toggle).toBeChecked();
      await expect.poll(spaced).toBe(true);
      await expect.poll(leading).toBe(roomy);
    });

    await test.step("the Show or hide hats command hides hats and leaves Cursorless on", async () => {
      await runCommand(app, page, ...TOGGLE);
      await expect(hats(page)).toHaveCount(0);
      await expect(page.locator('[data-setting="cursorless"]').getByRole("switch")).toBeChecked();
      await runCommand(app, page, ...TOGGLE);
      await expect.poll(() => hats(page).count()).toBeGreaterThan(0);
      await pressWindowKey(app, "Escape");
      await expect(promptInput(page)).toBeVisible();
      // Hat mode freezes the hats it starts with, so Settings' words must be gone from the page first.
      await expect(page.locator('[data-setting="cursorless"]')).toHaveCount(0);
    });

    await test.step("a word keeps its hat when the message scrolls by a line, under Balanced hat stability", async () => {
      const lines = Array.from({ length: 14 }, (_, n) => `row${n} river${n} stone${n}`);
      await promptInput(page).fill(lines.join("\n"));
      const hatsByWord = () =>
        page.evaluate(() =>
          Object.fromEntries(
            [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")]
              .filter((hat) => hat.dataset.hatWord?.match(/^(row|river|stone)\d+$/))
              .map((hat) => [hat.dataset.hatWord ?? "", hat.dataset.hat ?? ""]),
          ),
        );
      await expect.poll(async () => Object.keys(await hatsByWord()).length).toBeGreaterThan(3);
      const before = await hatsByWord();
      await promptInput(page).evaluate((field) => {
        const box = field as HTMLTextAreaElement;
        box.scrollTop -= Number.parseFloat(getComputedStyle(box).lineHeight) || 20;
      });
      // A rescan after the scroll shows a word that was out of view before it.
      await expect
        .poll(async () => Object.keys(await hatsByWord()).some((word) => !(word in before)))
        .toBe(true);
      const after = await hatsByWord();
      const kept = Object.keys(before).filter((word) => word in after);
      expect(kept.length).toBeGreaterThan(2);
      for (const word of kept) expect(after[word], word).toBe(before[word]);
      await promptInput(page).fill("alpha beta gamma");
    });

    await test.step("pick Greedy hat stability again, the default the rest of this journey runs under", async () => {
      // Under Balanced a word elsewhere in the window keeps a hat it had, so the rarer-letter step
      // below ranks the message's words from the caret only under Greedy, as Cursorless's hat
      // assignment page describes.
      await pressWindowKey(app, "k", ["meta"]);
      const search = commandSearch(page);
      await search.field.fill("keyboard");
      await pressWindowKey(app, "Enter");
      const stability = page.locator('[data-setting="cursorless-stability"]').getByRole("combobox");
      await expect(stability).toHaveValue("balanced");
      await stability.selectOption("greedy");
      await expect(stability).toHaveValue("greedy");
      await pressWindowKey(app, "Escape");
      await expect(promptInput(page)).toBeVisible();
      await expect(page.locator('[data-setting="cursorless"]')).toHaveCount(0);
    });

    await test.step("a grey hat is named by its character alone", async () => {
      await promptInput(page).fill("qj zx");
      await runCommand(app, page, ...TAKE);
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      const hat = await untilHat(page, "qj", "message");
      expect(hat.style).toBe("default");
      await pressWindowKey(app, hat.char);
      await expect(page.locator("[data-hats-status]")).toBeHidden();
      await expect.poll(() => selected(page)).toBe("qj");
      await promptInput(page).fill("alpha beta gamma");
    });

    await test.step("three words of two rare letters wear the hats Cursorless's documented rules give them", async () => {
      // Written from cursorless.org's "Hat assignment" page: the gray dot over the second letter, then the gray dot over
      // the first, then the first colored dot over the second letter. Which word wears which depends on the cursor.
      await promptInput(page).fill("qj qj qj");
      // A word keeps the hat it already wore, and the Activity strip's "quiet" can wear the grey q from an earlier step,
      // so the hats are hidden and shown again to allocate them from none.
      await runCommand(app, page, ...TOGGLE);
      await expect(hats(page)).toHaveCount(0);
      await runCommand(app, page, ...TOGGLE);
      await expect
        .poll(async () =>
          (
            await page.evaluate(() =>
              [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")]
                .filter((hat) => hat.dataset.hatWord === "qj")
                .map((hat) => hat.dataset.hat ?? ""),
            )
          ).sort(),
        )
        .toEqual(["blue-j", "default-j", "default-q"]);
      await promptInput(page).fill("alpha beta gamma");
    });

    await test.step("hat mode takes a word of the main message by its hat's keys", async () => {
      await runCommand(app, page, ...TAKE);
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      const hat = await untilHat(page, "alpha", "message");
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      await pressHat(app, hat);
      await expect(page.locator("[data-hats-status]")).toBeHidden();
      await expect.poll(() => selected(page)).toBe("alpha");
    });

    await test.step("hat mode takes the empty message box by its hat and puts the cursor in it", async () => {
      await promptInput(page).fill("");
      // The window puts focus back in the main message when nothing holds it, so the cursor waits in the card's own reply box.
      await focusOn(cardReply(page).field);
      await runCommand(app, page, ...TAKE);
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      await expect(page.locator("[data-hats-overlay]")).toHaveAttribute("data-hats-frozen", "");
      await expect.poll(async () => (await hatOnEmptyMessageBox(page))?.char ?? "").not.toBe("");
      const hat = await hatOnEmptyMessageBox(page);
      if (!hat) throw new Error("no hat on the empty message box");
      await pressHat(app, hat);
      await expect(page.locator("[data-hats-status]")).toBeHidden();
      await expect(promptInput(page)).toBeFocused();
      await promptInput(page).fill("alpha beta gamma");
    });

    await test.step("copy takes a word onto the clipboard and leaves hat mode", async () => {
      await runCommand(app, page, ...TAKE);
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      const hat = await untilHat(page, "beta", "message");
      await pressWindowKey(app, "c", ["control"]);
      await pressHat(app, hat);
      await expect(page.locator("[data-hats-status]")).toBeHidden();
      await expect.poll(() => selected(page)).toBe("beta");
      // The native clipboard is read only on the disposable Linux CI desktop, as the other copy journeys do.
      if (process.platform === "linux" && process.env.CI === "true")
        await expect
          .poll(() => readInMain(() => app.evaluate(({ clipboard }) => clipboard.readText())))
          .toBe("beta");
    });

    await test.step("bring writes a word of a button into the message box that had focus", async () => {
      await promptInput(page).fill("");
      await focusOn(promptInput(page));
      const word = BUTTON_WORD;
      await runCommand(app, page, ...TAKE);
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      const hat = await untilHat(page, word, "button");
      await pressWindowKey(app, "b", ["control"]);
      await pressHat(app, hat);
      await expect(page.locator("[data-hats-status]")).toBeHidden();
      await expect(promptInput(page)).toHaveValue(word);
    });

    await test.step("chuck removes a word, change removes it and leaves the caret there", async () => {
      await promptInput(page).fill("alpha beta gamma");
      await runCommand(app, page, ...TAKE);
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      const chuck = await untilHat(page, "alpha", "message");
      await pressWindowKey(app, "x", ["control"]);
      await pressHat(app, chuck);
      await expect(promptInput(page)).toHaveValue("beta gamma");
      await runCommand(app, page, ...TAKE);
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      const change = await untilHat(page, "gamma", "message");
      await pressWindowKey(app, "g", ["control"]);
      await pressHat(app, change);
      await expect(promptInput(page)).toHaveValue("beta ");
      const caret = await promptInput(page).evaluate((field) => {
        const input = field as HTMLTextAreaElement;
        return [input.selectionStart, input.selectionEnd];
      });
      expect(caret).toEqual([5, 5]);
    });

    await test.step("chuck refuses in words on text that is not a message box", async () => {
      const word = BUTTON_WORD;
      const before = await page.locator("body").innerText();
      await runCommand(app, page, ...TAKE);
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      const hat = await untilHat(page, word, "button");
      await pressWindowKey(app, "x", ["control"]);
      await pressHat(app, hat);
      await expect(page.locator("[data-hats-status]")).toHaveText(m.hatsNotEditableBox());
      expect(await page.locator("body").innerText()).toContain(word);
      expect(before).toContain(word);
      await pressWindowKey(app, "Escape");
    });

    await test.step("follow clicks the button a word sits on", async () => {
      await page.evaluate(() => {
        const seen: string[] = [];
        (window as unknown as { hatClicks: string[] }).hatClicks = seen;
        document.addEventListener(
          "click",
          (event) => {
            const control = (event.target as Element).closest("button, a[href], [role='button']");
            if (control) seen.push((control.textContent ?? "").trim());
          },
          true,
        );
      });
      const word = BUTTON_WORD;
      await runCommand(app, page, ...TAKE);
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      const hat = await untilHat(page, word, "button");
      await pressWindowKey(app, "o", ["control"]);
      await pressHat(app, hat);
      await expect(page.locator("[data-hats-status]")).toBeHidden();
      await expect
        .poll(() =>
          page.evaluate(
            (name) =>
              (window as unknown as { hatClicks: string[] }).hatClicks.filter((text) =>
                text.includes(name),
              ).length,
            word,
          ),
        )
        .toBeGreaterThan(0);
    });

    await test.step("Escape leaves hat mode and nothing is recorded after it", async () => {
      await runCommand(app, page, ...TAKE);
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      await pressWindowKey(app, "Escape");
      await expect(page.locator("[data-hats-status]")).toBeHidden();
      // A window command's key runs again once recording has ended; while hat mode recorded it, the key went to hat mode.
      await pressWindowKey(app, "k", ["meta"]);
      await expect(commandSearch(page).dialog).toBeVisible();
      await pressWindowKey(app, "Escape");
      await expect(commandSearch(page).dialog).toHaveCount(0);
    });
  } finally {
    await close();
  }
});

test("hat mode started with focus in a card's frame still takes the window's word by its keys", {
  tag: MAC_ONLY_TAG,
}, async () => {
  // Show or hide hats and Take a word by its hat have keys only on a Mac, and command search would take the frame's focus away.
  test.skip(
    process.platform !== "darwin",
    "only the key chord starts hat mode with a frame focused",
  );
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-hats-frame-");
  seedHatsCard(userDataDir);
  const { app, page, close } = await launchApp({
    userDataDir,
    withMockProvider: true,
    keys: "vim",
    hats: true,
  });
  try {
    await showCard(page, CARD_TITLE);
    await promptInput(page).fill("alpha beta gamma");
    const field = cardBody(page, CARD_TITLE).getByLabel("File name");
    await focusOn(field);
    await frameHoldsWindowFocus(field);
    await expect(field).toBeFocused();

    await pressWindowKey(app, "h", ["control", "meta"]);
    await expect(page.locator("[data-hats-status]")).toBeVisible();
    const hat = await untilHat(page, "beta", "message");
    await pressHat(app, hat);
    await expect(page.locator("[data-hats-status]")).toBeHidden();
    await expect.poll(() => selected(page)).toBe("beta");
    // The frame's field heard no key, and Vim's g then b did not run behind the mode.
    await expect(cardBody(page, CARD_TITLE).getByLabel("File name")).toHaveValue("");
  } finally {
    await close();
  }
});
