import { expect, type Page, test } from "@playwright/test";
import { HAT_COLOR_KEYS, type HatColor } from "../../src/shared/hats";
import { launchApp } from "./launch";
import { promptInput } from "./prompt";
import { commandSearch, pressWindowKey } from "./windowKeys";

/**
 * Cursorless hats (docs/hats.md; FORK-25's plan card): off until Settings →
 * Keyboard turns the Cursorless switch on, then a coloured hat over a letter
 * of each word the window shows, a Show or hide hats command that leaves
 * Cursorless on, and hat mode, where a hat's keys take or chuck a word.
 */

const hats = (page: Page) => page.locator("[data-hats-overlay] [data-hat]");

/** The hat over a letter of a word in the main message, as its colour and character. */
async function hatOverWord(page: Page, word: string): Promise<{ color: string; char: string }> {
  const found = await promptInput(page).evaluate((field, word) => {
    const box = field.getBoundingClientRect();
    for (const hat of document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")) {
      const at = hat.getBoundingClientRect();
      if (
        hat.dataset.hatWord === word &&
        at.left >= box.left &&
        at.right <= box.right &&
        at.top >= box.top - 12 &&
        at.bottom <= box.bottom
      )
        return hat.dataset.hat ?? "";
    }
    return "";
  }, word);
  const split = found.lastIndexOf("-");
  const color = found.slice(0, split);
  const char = found.slice(split + 1);
  if (!color || !char) throw new Error(`no hat over the main message: ${found}`);
  return { color, char };
}

test("hats are off until Settings turns Cursorless on, then hide, show and take words by keyboard", async () => {
  test.setTimeout(120_000);
  const { app, page, close } = await launchApp({ withMockProvider: true });
  try {
    await test.step("start with no hats while the Cursorless switch is off", async () => {
      await promptInput(page).fill("alpha beta gamma");
      await expect(hats(page)).toHaveCount(0);
    });

    await test.step("turn Cursorless on in Settings, Keyboard: hats appear", async () => {
      await pressWindowKey(app, "k", ["meta"]);
      const search = commandSearch(page);
      await search.field.fill("keyboard");
      await pressWindowKey(app, "Enter");
      const row = page.locator('[data-setting="cursorless"]');
      await expect(row).toBeVisible();
      await row.getByRole("switch").click();
      await expect.poll(() => hats(page).count()).toBeGreaterThan(0);
    });

    await test.step("the Show or hide hats key hides hats and leaves Cursorless on", async () => {
      await pressWindowKey(app, "h", ["control", "alt"]);
      await expect(hats(page)).toHaveCount(0);
      await expect(page.locator('[data-setting="cursorless"]').getByRole("switch")).toBeChecked();
      await pressWindowKey(app, "h", ["control", "alt"]);
      await expect.poll(() => hats(page).count()).toBeGreaterThan(0);
    });

    await test.step("hat mode takes a word of the main message by its hat's keys", async () => {
      await pressWindowKey(app, "Escape");
      await expect(promptInput(page)).toBeVisible();
      await expect.poll(() => hats(page).count()).toBeGreaterThan(0);
      await expect
        .poll(() =>
          hatOverWord(page, "alpha").then(
            () => true,
            () => false,
          ),
        )
        .toBe(true);
      const { color, char } = await hatOverWord(page, "alpha");
      await pressWindowKey(app, "h", ["control", "meta"]);
      await expect(page.locator("[data-hats-status]")).toBeVisible();
      await page.keyboard.press(HAT_COLOR_KEYS[color as HatColor]);
      await page.keyboard.press(char);
      await expect(page.locator("[data-hats-status]")).toBeHidden();
      const taken = await promptInput(page).evaluate((field) => {
        const input = field as HTMLTextAreaElement;
        return input.value.slice(input.selectionStart, input.selectionEnd);
      });
      expect(taken).toBe("alpha");
    });

    await test.step("chuck removes a word from the main message", async () => {
      await expect.poll(() => hats(page).count()).toBeGreaterThan(0);
      await expect
        .poll(() =>
          hatOverWord(page, "alpha").then(
            () => true,
            () => false,
          ),
        )
        .toBe(true);
      const { color, char } = await hatOverWord(page, "alpha");
      await pressWindowKey(app, "h", ["control", "meta"]);
      await page.keyboard.press("Control+x");
      await page.keyboard.press(HAT_COLOR_KEYS[color as HatColor]);
      await page.keyboard.press(char);
      await expect(promptInput(page)).toHaveValue("beta gamma");
    });
  } finally {
    await close();
  }
});
