import type { Card, CardAction } from "@shared/cards";
import { DEFAULT_SAVED_KEYMAP, keymapSnapshot } from "@shared/keymap";
import { PLATFORM_ATTRIBUTE } from "@shared/platform";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { useShellStore } from "../../src/renderer/src/app/store";
import { PENDING_LABEL } from "../../src/renderer/src/design/core/Button";
import { fakeBridge } from "./bridge";
import { brokenWords } from "./brokenWords";
import { seededHome, subscribed } from "./freshHome";
import { within } from "./layout";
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
 * pressed or at rest, and a broken word is read the way it is drawn (FORK-1520).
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

const choiceButtons = () =>
  [...document.querySelectorAll<HTMLElement>("[data-card-actions] button")].filter(
    (b) => b.closest("[data-card-footer-group='choices']") && b.hasAttribute("data-card-choice"),
  );

/** Each choice button's place on the card's row of buttons and its size, to a tenth of a pixel. */
function places() {
  const row = document.querySelector<HTMLElement>("[data-card-actions]") as HTMLElement;
  const from = row.getBoundingClientRect();
  return choiceButtons().map((button) => {
    const { left, top, width, height } = button.getBoundingClientRect();
    return [left - from.left, top - from.top, width, height].map((px) => Math.round(px * 10) / 10);
  });
}

/**
 * The rows the choice buttons stand on, the words drawn broken in them, and
 * whether the default shares its row with the choice before it.
 */
function footer() {
  const buttons = choiceButtons();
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
  // The widths kept at rest are compared with the pressed row's, so both need the labels' own font.
  await document.fonts.ready;
  await stageAtRest();
  expect(footer()).toMatchObject({ rows: 1, broken: [] });

  // At every width no word breaks and the default never stands apart from the choice before it.
  const rows = new Set<number>();
  const atRest = new Map<number, number[][]>();
  for (const width of WIDTHS) {
    await page.viewport(width, 800);
    await stageAtRest();
    const at = footer();
    expect(at.broken, `${width} wide`).toEqual([]);
    expect(at.neighbourShares, `${width} wide`).toBe(true);
    rows.add(at.rows);
    atRest.set(width, places());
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
  const shipped = { saved: DEFAULT_SAVED_KEYMAP, unreadable: false };
  document.documentElement.setAttribute(PLATFORM_ATTRIBUTE, "linux");
  bridge.push("inf:keyboard:keymap", keymapSnapshot(shipped, 100, [], "ctrl"));
  await offer(FOUR);
  await expect.element(page.getByText("Ctrl+1", { exact: true })).toBeVisible();
  for (const width of WIDTHS) {
    await page.viewport(width, 800);
    await stageAtRest();
    expect(footer().broken, `with Linux's keys, ${width} wide`).toEqual([]);
  }

  // A pressed choice that waits on its card reads Working..., longer than Not now: the word stays
  // whole inside its button, and the press moves no button and changes no button's size.
  document.documentElement.setAttribute(PLATFORM_ATTRIBUTE, "darwin");
  bridge.push("inf:keyboard:keymap", keymapSnapshot(shipped, 101, [], "mac"));
  useShellStore.setState({ choiceLeavesAtOnce: false });
  bridge.answer("inf:cards:act", () => new Promise(() => {}));
  await expect.element(page.getByText("⌘1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Not now", exact: true }).click();
  const pressed = page.getByRole("button", { name: PENDING_LABEL, exact: true });
  await expect.element(pressed).toBeDisabled();
  for (const width of WIDTHS) {
    await page.viewport(width, 800);
    await stageAtRest();
    const word = page.getByText(PENDING_LABEL, { exact: true }).elements();
    const shown = word.find((each) => each.checkVisibility({ visibilityProperty: true }));
    const text = document.createRange();
    text.selectNodeContents(shown as Element);
    const button = pressed.element();
    expect(footer().broken, `pressed, ${width} wide`).toEqual([]);
    expect(
      within(text.getBoundingClientRect(), button.getBoundingClientRect()),
      `the pressed word in its button, ${width} wide`,
    ).toEqual([]);
    expect(places(), `the pressed row, ${width} wide`).toEqual(atRest.get(width));
  }
});
