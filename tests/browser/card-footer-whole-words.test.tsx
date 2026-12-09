import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * The captain, on the destination card: "Can we update the card buttons
 * then", after its four buttons drew words broken inside (Contribut / e).
 * Chosen on FORK-34's review: wrap whole buttons only where a word would
 * break, and keep one row wherever the labels fit.
 */

const TITLE = "Where should the footer change go?";
const FOUR = [
  { id: "keep", label: "Keep changes in my fork" },
  { id: "ask", label: "Ask on each change" },
  { id: "later", label: "Not now" },
  { id: "original", label: "Contribute to original", default: true },
];
/** Each choice button's words, and the rows they stand on. */
function footer() {
  const buttons = [...document.querySelectorAll<HTMLElement>("[data-card-actions] button")].filter(
    (b) => b.closest("[data-card-footer-group='choices']"),
  );
  const rows = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top)));
  return {
    rows: rows.size,
    // A word broken inside shows as a button whose text is wider than its own box.
    broken: buttons.filter((b) => b.scrollWidth > b.clientWidth + 0.5).length,
    lastRowCount: buttons.filter(
      (b) => Math.round(b.getBoundingClientRect().top) === Math.max(...[...rows]),
    ).length,
  };
}

test("labels wrapping at spaces keep one row; a word that would break moves whole buttons down with the default's neighbour", async () => {
  const home = subscribed(await seededHome({ title: TITLE, actions: FOUR }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:cards:saved-files", { files: [], batch: null });
  await page.viewport(900, 800);
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  await bodyDrawn(TITLE);
  await stageAtRest();
  expect(footer()).toMatchObject({ rows: 1, broken: 0 });

  await page.viewport(560, 800);
  await stageAtRest();
  await expect.poll(() => footer().rows).toBeGreaterThan(1);
  const narrow = footer();
  expect(narrow.broken).toBe(0);
  expect(narrow.lastRowCount).toBeGreaterThanOrEqual(2);
});
