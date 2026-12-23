import type { Card } from "@shared/cards";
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
 * break, and keep one row wherever the labels fit. A default too long to
 * stand whole beside Chat wraps at its spaces, since the default keeps Chat
 * beside it (design skill ResponseCard footer rule; FORK-1440).
 */

const TITLE = "Where should the footer change go?";
const FOUR = [
  { id: "keep", label: "Keep changes in my fork" },
  { id: "ask", label: "Ask on each change" },
  { id: "later", label: "Not now" },
  { id: "original", label: "Contribute to original", default: true },
];
const LONG_DEFAULT = [
  { id: "keep", label: "Keep changes in my fork" },
  { id: "ask", label: "Ask on each change" },
  {
    id: "original",
    label: "Contribute this change to the original project and keep a copy in my fork",
    default: true,
  },
];

/**
 * The choice buttons, the rows they stand on, whether a word is wider than
 * its own button (read with word breaks off, so a word the card would break
 * shows), and whether the default shares its row with the choice before it.
 */
function footer() {
  const buttons = [...document.querySelectorAll<HTMLElement>("[data-card-actions] button")].filter(
    (b) => b.closest("[data-card-footer-group='choices']") && b.hasAttribute("data-card-choice"),
  );
  const top = (b: HTMLElement) => Math.round(b.getBoundingClientRect().top);
  const broken = buttons.filter((b) => {
    const kept = b.style.overflowWrap;
    b.style.overflowWrap = "normal";
    const wider = b.scrollWidth > b.clientWidth + 0.5;
    b.style.overflowWrap = kept;
    return wider;
  }).length;
  const at = buttons.findIndex((b) => b.hasAttribute("data-card-action-default"));
  return {
    rows: new Set(buttons.map(top)).size,
    broken,
    neighbourShares: top(buttons[at - 1] as HTMLElement) === top(buttons[at] as HTMLElement),
  };
}

/** Whether the default and Chat share a row, and how far either passes its row's edges. */
function lastPair() {
  const row = document.querySelector<HTMLElement>("[data-card-actions]") as HTMLElement;
  const style = getComputedStyle(row);
  const room = row.getBoundingClientRect();
  const left = room.left + Number.parseFloat(style.paddingInlineStart);
  const right = room.right - Number.parseFloat(style.paddingInlineEnd);
  const [chosen, chat] = ["[data-card-action-default]", "[data-card-chat]"].map((selector) =>
    (row.querySelector(selector) as HTMLElement).getBoundingClientRect(),
  ) as [DOMRect, DOMRect];
  return {
    share: Math.round(chosen.top) === Math.round(chat.top),
    past: Math.max(0, Math.round(left - chosen.left), Math.round(chat.right - right)),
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

  // Every width from the card's usual footer row down to a narrow one: no word breaks and the
  // default never stands apart from the choice before it.
  const rows = new Set<number>();
  for (let width = 900; width >= 480; width -= 20) {
    await page.viewport(width, 800);
    await stageAtRest();
    const at = footer();
    expect(at.broken, `${width} wide`).toBe(0);
    expect(at.neighbourShares, `${width} wide`).toBe(true);
    rows.add(at.rows);
  }
  expect(Math.max(...rows)).toBeGreaterThan(1);

  // A default longer than the room Chat leaves it gives way at its spaces, inside the row.
  const [card] = home["inf:cards:list"] as [Card];
  bridge.push("inf:cards", [{ ...card, actions: LONG_DEFAULT }]);
  await expect.element(page.getByRole("button", { name: LONG_DEFAULT[2]?.label })).toBeVisible();
  for (const width of [900, 560, 480]) {
    await page.viewport(width, 800);
    await stageAtRest();
    expect(footer().broken, `the long default, ${width} wide`).toBe(0);
    expect(lastPair(), `the long default, ${width} wide`).toEqual({ share: true, past: 0 });
  }
});
