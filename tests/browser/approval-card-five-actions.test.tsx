import type { Card } from "@shared/cards";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { CARD_DRAG_MIN, CARD_SIZES } from "../../src/renderer/src/cards/cardGeometry";
import { fakeBridge } from "./bridge";
import { brokenWords } from "./brokenWords";
import { box, frames, part, shown } from "./cardBodyRoom";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * INF-14504, filed while building INF-14372: the approval card of a kept
 * GitHub write that offers Yes, and make it standing beside Only this time,
 * Allow for this task, Always allow here and Not now wrapped four of its
 * five labels onto two lines each at the card's usual width. Under the
 * footer rule from FORK-34's review, which
 * tests/browser/card-footer-whole-words.test.tsx asserts, a label may wrap
 * at its spaces to keep one row, but no word is ever broken inside its
 * button, as the four-action card does. FORK-1440: on a narrow card Chat
 * dropped to a row of its own under the default, which the design skill's
 * ResponseCard footer rule forbids. Data: the host's own approval
 * card for a side-effect task's reply on its project's issue, with and
 * without the words its crewmate offered to make standing.
 */

const INPUT = {
  task: "Reply on meterlab's cold start issue",
  reason: "Tell the reporter the cold start fix shipped.",
  reply: "Thanks for the report: the cold start fix shipped in 2.4.0.",
  standing: "Post replies that thank reporters and name the release on meterlab's issues",
};

/**
 * A footer button as the captain sees it: its label, how many lines the label takes, the words
 * drawn broken in it, and its box.
 */
type Drawn = {
  label: string;
  lines: number;
  broken: string[];
  box: DOMRect;
  isDefault: boolean;
  chat: boolean;
};

function drawnButtons(): Drawn[] {
  const actions = part("[data-card-actions]") as HTMLElement;
  return [...actions.querySelectorAll<HTMLButtonElement>("button")].map((button) => {
    const range = document.createRange();
    const tops = new Set<number>();
    let label = "";
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      // The label only: the key and the unshown pending words are hidden from reading too.
      if (node.parentElement?.closest('[aria-hidden="true"]') || !node.textContent?.trim())
        continue;
      label += node.textContent;
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) tops.add(Math.round(rect.top));
    }
    return {
      label: label.trim(),
      lines: tops.size,
      broken: brokenWords(button),
      box: box(button),
      isDefault: button.hasAttribute("data-card-action-default"),
      chat: button.hasAttribute("data-card-chat"),
    };
  });
}

/** The room inside the buttons' row, and the gap its groups put between two buttons. */
function rowRoom(): { width: number; gap: number } {
  const actions = part("[data-card-actions]") as HTMLElement;
  const style = getComputedStyle(actions);
  return {
    width:
      actions.clientWidth -
      Number.parseFloat(style.paddingInlineStart) -
      Number.parseFloat(style.paddingInlineEnd),
    gap: Number.parseFloat(style.columnGap),
  };
}

async function footerOf(offered: Card) {
  await expect
    .element(page.getByRole("region", { name: offered.title, exact: true }))
    .toBeVisible();
  await expect.poll(() => drawnButtons().length).toBe(offered.actions.length + 1);
  await stageAtRest();
  await frames(4);
  return drawnButtons();
}

/** The footer rule (design skill ResponseCard) for a card offering these actions, at `where`. */
function expectFooterRule(offered: Card, drawn: Drawn[], where: string) {
  expect(drawn.map((button) => button.label)).toEqual(
    expect.arrayContaining(offered.actions.map((action) => action.label)),
  );
  // Labels may wrap at their spaces; a word is never broken inside its button.
  expect(
    drawn.flatMap((button) => button.broken),
    `words broken inside a button, ${where}`,
  ).toEqual([]);
  // The default never sits alone on a row: Chat shares the last one, at its trailing edge.
  const rows = [...new Set(drawn.map((button) => Math.round(button.box.top)))];
  const last = Math.max(...rows);
  const recommended = drawn.find((button) => button.isDefault);
  const chat = drawn.find((button) => button.chat);
  expect(
    recommended && Math.round(recommended.box.top),
    `the top of the default's row against the last row's, ${where}`,
  ).toBe(last);
  expect(
    chat && Math.round(chat.box.top),
    `the top of Chat's row against the last row's, ${where}`,
  ).toBe(last);
  expect(chat?.box.right).toBeCloseTo(Math.max(...drawn.map((button) => button.box.right)), 0);
  // Buttons that fit one row keep one: a second row comes only for what does not fit.
  const room = rowRoom();
  const oneRow =
    drawn.reduce((sum, button) => sum + button.box.width, 0) + room.gap * (drawn.length - 1);
  if (oneRow <= room.width + 0.5)
    expect(rows, `a footer that fits one row, ${where}`).toHaveLength(1);
}

const surfaceWidth = () => box(shown("[data-card-surface]") as HTMLElement).width;
const rightEdge = () =>
  document.querySelector<HTMLElement>('[data-card-edge="right"]') as HTMLElement;

/**
 * Narrows the shown card one key step at a time on its right edge, as the
 * captain's keyboard does, down to its narrowest, and checks the footer at
 * each width: no word breaks inside a button there.
 */
async function expectAtEveryWidth(offered: Card) {
  while (Number(rightEdge().getAttribute("aria-valuenow")) > CARD_DRAG_MIN) {
    const before = surfaceWidth();
    rightEdge().focus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect.poll(surfaceWidth).toBeLessThan(before);
    await stageAtRest();
    await frames(4);
    expectFooterRule(offered, drawnButtons(), `${Math.round(surfaceWidth())} px wide`);
  }
}

/**
 * Narrows the window until the last two choices and Chat are wider than one
 * row, and checks the footer there. At the card's narrowest dragged width the
 * three fit one row on Linux CI and not on a Mac, so that width alone does not
 * reach the case everywhere.
 */
async function expectWhereLastThreeDoNotFit(offered: Card) {
  await page.viewport(480, 800);
  await stageAtRest();
  await frames(4);
  const drawn = drawnButtons();
  const room = rowRoom();
  const lastThree =
    drawn.slice(-3).reduce((sum, button) => sum + button.box.width, 0) + 2 * room.gap;
  expect(lastThree, "the last two choices and Chat on one row").toBeGreaterThan(room.width);
  expectFooterRule(offered, drawn, "in a 480 px window");
  await openSize();
}

test("the approval card with Yes, and make it standing draws all five labels with no word broken, wrapping at spaces to keep one row, the default beside Chat, as the four-action card does", async () => {
  const home = subscribed(await seededHome(INPUT));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  const cards = home["inf:cards:list"] as Card[];
  const standing = cards.find((each) => each.actions.length === 5) as Card;
  const plain = cards.find((each) => each.actions.length === 4) as Card;
  await openSize();
  await openWindow(bridge);
  // This test measures a Wide card at its own 800 px; the fork grows one by the mini-map's room, so that
  // switch is off here and the grown card is checked in fork_card-mini-map-widens.test.tsx.
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.setState({ cardMiniMapWidens: false });

  // Section: at the usual width the five-action card keeps every word whole, wrapping labels at their spaces to keep one row.
  bridge.push("inf:cards", [standing]);
  const five = await footerOf(standing);
  expect(surfaceWidth(), "the card's usual width").toBeCloseTo(CARD_SIZES.wide, 0);
  expectFooterRule(standing, five, "at the usual width");

  // Section: narrowed by the captain's keyboard, it keeps every word whole at every width.
  await expectAtEveryWidth(standing);

  // Section: where the last two choices and Chat cannot share a row, Chat stays beside the default.
  await expectWhereLastThreeDoNotFit(standing);

  // Section: the four-action card, the same card without the standing yes, draws the same way.
  bridge.push("inf:cards", [plain]);
  const four = await footerOf(plain);
  expect(surfaceWidth(), "the card's usual width").toBeCloseTo(CARD_SIZES.wide, 0);
  expectFooterRule(plain, four, "at the usual width");
  await expectAtEveryWidth(plain);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
