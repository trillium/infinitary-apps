import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { rescanHats } from "../../src/renderer/src/hats/hatsState";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { hatWordsOver } from "./hatWords";
import { openSize, openWindow } from "./window";

/**
 * Intent: hat mode started from command search freezes hats only over words
 * still on screen, never over the closing search's words, and the window's
 * other words keep the hats they wore before (docs/hats.md, "Hat mode"; found
 * while fixing the Cursorless panel hats journey, where hats stayed where the
 * search had been and words changed hat as hat mode began). Fixture: a
 * subscribed home's window with a message typed in its message box, and hat
 * mode started by the search's "take a word by its hat" row and Enter.
 * Failure: a hat on a word of the closed search, or a word that showed before
 * the search wearing another hat once hat mode has frozen the hats.
 */

const MESSAGE = "Ship the engine release today";

const messageBox = () => document.querySelector<HTMLTextAreaElement>('[name="task-prompt"]');
const search = () => document.querySelector<HTMLElement>("[data-command-search]");

/**
 * Each drawn hat's style, by its word, its row and its place among that
 * word's hats on the row: a hat's left edge moves with the letter it sits
 * over, its row does not.
 */
function drawnHats(): Record<string, string> {
  const seen = new Map<string, number>();
  const hats = [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")]
    .map((hat) => ({ hat, at: hat.getBoundingClientRect() }))
    .sort((a, b) => a.at.top - b.at.top || a.at.left - b.at.left);
  const worn: Record<string, string> = {};
  for (const { hat, at } of hats) {
    const row = `${hat.dataset.hatWord}@${Math.round(at.top)}`;
    const nth = seen.get(row) ?? 0;
    seen.set(row, nth + 1);
    worn[`${row}#${nth}`] = hat.dataset.hat ?? "";
  }
  return worn;
}

test("hat mode from command search freezes no hat on the closed search, and the window's words keep the hats they wore before it", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  await openSize();
  await openWindow(bridge);
  await expect.poll(messageBox).not.toBeNull();
  await userEvent.fill(page.elementLocator(messageBox() as HTMLTextAreaElement), MESSAGE);
  await expect
    .poll(() => hatWordsOver(messageBox()))
    .toEqual(expect.arrayContaining(["Ship", "engine", "today"]));
  await rescanHats(false);
  const before = drawnHats();

  bridge.push("inf:keyboard:command", { command: "commands.search" });
  await expect.poll(search).not.toBeNull();
  await userEvent.keyboard("take a word by its hat");
  await expect
    .poll(() =>
      document.querySelector('[data-command="hats.take"]')?.getAttribute("aria-selected"),
    )
    .toBe("true");
  // The search's own words wear hats while it is open, the cheapest among them.
  await expect.poll(() => hatWordsOver(search())).toEqual(expect.arrayContaining(["Take"]));

  await userEvent.keyboard("{Enter}");
  await expect.poll(() => document.querySelector("[data-hats-legend]")).not.toBeNull();
  await expect.poll(search).toBeNull();
  expect(document.activeElement).toBe(messageBox());
  expect(drawnHats()).toEqual(before);
});
