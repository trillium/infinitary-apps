import type { Card, CardAction } from "@shared/cards";
import { DEFAULT_SAVED_KEYMAP, keymapSnapshot } from "@shared/keymap";
import { PLATFORM_ATTRIBUTE } from "@shared/platform";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { brokenWords } from "./brokenWords";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * The captain, on the destination card: "Can we update the card buttons
 * then", after its four buttons drew words broken inside (Contribut / e).
 * Chosen on FORK-34's review: wrap whole buttons only where a word would
 * break, and keep one row wherever the labels fit. A default too long to
 * stand whole beside Chat wraps at its spaces, since the default keeps Chat
 * beside it (design skill ResponseCard footer rule; FORK-1440). At every
 * card width a button breaks inside a word only when that word cannot fit,
 * and a broken word is read the way it is drawn (FORK-1520).
 */

const TITLE = "Where should the footer change go?";
const FOUR: CardAction[] = [
  { id: "keep", label: "Keep changes in my fork" },
  { id: "ask", label: "Ask on each change" },
  { id: "later", label: "Not now" },
  { id: "original", label: "Contribute to original", default: true },
];
const LONG_DEFAULT: CardAction[] = [
  { id: "keep", label: "Keep changes in my fork" },
  { id: "ask", label: "Ask on each change" },
  {
    id: "original",
    label: "Contribute this change to the original project and keep a copy in my fork",
    default: true,
  },
];

/** The window widths read, from the card's usual footer row down to a narrow one. */
const WIDTHS = Array.from({ length: 22 }, (_, step) => 900 - step * 20);

/**
 * The rows the choice buttons stand on, the words drawn broken in them, and
 * whether the default shares its row with the choice before it.
 */
function footer() {
  const buttons = [...document.querySelectorAll<HTMLElement>("[data-card-actions] button")].filter(
    (b) => b.closest("[data-card-footer-group='choices']") && b.hasAttribute("data-card-choice"),
  );
  const top = (b: HTMLElement) => Math.round(b.getBoundingClientRect().top);
  const at = buttons.findIndex((b) => b.hasAttribute("data-card-action-default"));
  return {
    rows: new Set(buttons.map(top)).size,
    broken: buttons.flatMap(brokenWords),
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
  expect(footer()).toMatchObject({ rows: 1, broken: [] });

  // At every width no word breaks and the default never stands apart from the choice before it.
  const rows = new Set<number>();
  for (const width of WIDTHS) {
    await page.viewport(width, 800);
    await stageAtRest();
    const at = footer();
    expect(at.broken, `${width} wide`).toEqual([]);
    expect(at.neighbourShares, `${width} wide`).toBe(true);
    rows.add(at.rows);
  }
  expect(Math.max(...rows)).toBeGreaterThan(1);

  const [card] = home["inf:cards:list"] as [Card];
  const offer = async (actions: CardAction[]) => {
    bridge.push("inf:cards", [{ ...card, actions }]);
    await expect.element(page.getByRole("button", { name: actions.at(-1)?.label })).toBeVisible();
  };

  // A default longer than the room Chat leaves it gives way at its spaces, inside the row, and
  // the shorter choices beside it keep their words whole.
  await offer(LONG_DEFAULT);
  for (const width of WIDTHS) {
    await page.viewport(width, 800);
    await stageAtRest();
    expect(footer().broken, `beside the long default, ${width} wide`).toEqual([]);
    expect(lastPair(), `the long default, ${width} wide`).toEqual({ share: true, past: 0 });
  }

  // Linux and Windows draw longer keys, Ctrl+1 for ⌘1, which leave a word less room.
  document.documentElement.setAttribute(PLATFORM_ATTRIBUTE, "linux");
  const shipped = { saved: DEFAULT_SAVED_KEYMAP, unreadable: false };
  bridge.push("inf:keyboard:keymap", keymapSnapshot(shipped, 100, [], "ctrl"));
  await offer(FOUR);
  await expect.element(page.getByText("Ctrl+1", { exact: true })).toBeVisible();
  for (const width of WIDTHS) {
    await page.viewport(width, 800);
    await stageAtRest();
    expect(footer().broken, `with Linux's keys, ${width} wide`).toEqual([]);
  }
});
