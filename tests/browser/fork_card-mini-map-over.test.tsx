import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { mapEdge } from "../../src/renderer/src/cards/fork_CardMiniMap";
import { MAP_EDGE, MAP_ROOM, MAP_WIDTH } from "../../src/renderer/src/cards/fork_cardMiniMapRoom";
import { MAXIMIZE_LABEL, RESTORE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import {
  answerStack,
  bodyDrawn,
  cardBodyFrame,
  inCardBody,
  inShown,
  SHOWN_ENTRY,
  showCard,
  stageAtRest,
} from "./stack";
import { openWindow } from "./window";

/**
 * Intent: the captain's "this minimap feature si good but it isnt suppose to take up horizontal
 * room, it is suppose to be sitting z layer above partially opaque", for the view "where I am trying
 * to conserve space so that more content is inside it": a maximized card in two columns
 * (docs/renderer.md, "The card mini-map"). Its words keep the width they have with no map, the map
 * lies over them see-through and turns solid under the pointer or the keyboard, its names and its
 * drag still scroll the card, and a link it covers keeps its press. The same card restored gives
 * the map its column back, as does the switch that turns the two columns off. Data: a crewmate's
 * card on trimming a quarterly export.
 */

const TITLE = "Trim the quarterly export to the files the team reads";
const PARAGRAPHS = [
  "The quarterly export holds three files: the report as a spreadsheet, the same figures as a printable page, and the raw rows the reviewers asked for last spring. Only the first two are opened now, and the raw rows take most of the space.",
  "Each export is sent to the finance team on the first Monday of the quarter. They open the spreadsheet to check the totals, print the page for the meeting, and have not opened the raw rows since the spring review ended.",
] as const;
const SECTIONS = ["Why", "What changed", "Before", "After", "How it was checked"] as const;
/** A short link at the end of its column, where the map lies over it. */
const LINK =
  '<p style="text-align:end"><a href="https://example.com/export" data-export>Export</a></p>';
const BODY = SECTIONS.map(
  (section) =>
    `<h2>${section}</h2>${PARAGRAPHS.map((text) => `<p>${text}</p>`)
      .join("")
      .repeat(3)}${LINK}`,
).join("");

const map = () => document.querySelector<HTMLElement>(`${SHOWN_ENTRY} [data-card-mini-map]`);
const shownMap = () => {
  const on = map();
  if (!on) throw new Error("The card draws no map");
  return on;
};
const body = () => inShown("[data-card-body]");
const frame = () => cardBodyFrame(TITLE) as HTMLIFrameElement;
const box = (element: Element) => element.getBoundingClientRect();
const padding = () => getComputedStyle(body()).paddingInlineEnd;
const opacity = () => Number(getComputedStyle(shownMap()).opacity);
/** The strip a scroll bar takes where bars take room, which the body's padding gives up (`--bar-room`). */
const strip = () => MAP_EDGE - mapEdge(document.documentElement);
/** The width the card's words have: the body's own less its usual 20 px at each end. */
const wholeWidth = () => body().offsetWidth - 40;

async function resize(label: string): Promise<void> {
  const button = page.getByRole("button", { name: label, exact: true }).query() as HTMLElement;
  button.focus();
  await userEvent.keyboard("{Enter}");
  await stageAtRest();
}

test("on a maximized card in two columns the mini-map lies over the words, see-through, takes no width, still moves the card and leaves a covered link its press", async () => {
  const home = subscribed(
    await seededHome({ notes: [{ title: TITLE, body: BODY, width: "wide" }] }),
  );
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  await page.viewport(1_400, 800);
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await stageAtRest();

  // Section: on the stage the map stands in a column of its own, solid, past the card's words.
  await expect.poll(() => map() !== null).toBe(true);
  expect(padding()).toBe(`${20 + MAP_ROOM - strip()}px`);
  expect(opacity()).toBe(1);
  expect(box(shownMap()).left).toBeGreaterThan(box(frame()).right);

  // Section: maximized, the words take the whole width and the map lies over their end, see-through.
  await resize(MAXIMIZE_LABEL);
  await expect.poll(padding).toBe(`${20 - strip()}px`);
  await expect.poll(() => box(frame()).width).toBeCloseTo(wholeWidth(), 0);
  await expect.poll(() => box(shownMap()).height).toBeGreaterThan(100);
  expect(box(shownMap()).right).toBeGreaterThan(box(frame()).right);
  expect(box(shownMap()).left).toBeCloseTo(
    box(body()).left + body().clientLeft + body().clientWidth - mapEdge(body()) - MAP_WIDTH,
    0,
  );
  await userEvent.unhover(body());
  await expect.poll(opacity).toBeLessThan(0.8);

  // Section: a link the map covers is pressed through it, and the map takes the press beside it.
  const linkTop = await inCardBody(TITLE, () => {
    const link = document.querySelector("[data-export]") as HTMLElement;
    return link.getBoundingClientRect().top;
  });
  const link = await inCardBody(TITLE, () => {
    const at = (document.querySelector("[data-export]") as HTMLElement).getBoundingClientRect();
    return { left: at.left, width: at.width, height: at.height };
  });
  const column = box(shownMap());
  const x = box(frame()).left + link.left + link.width / 2;
  expect(x, "the link stands under the map's column").toBeGreaterThan(column.left);
  body().scrollTop += box(frame()).top + linkTop - (column.top + 60);
  const at = () => box(frame()).top + linkTop + link.height / 2;
  await expect.poll(() => document.elementFromPoint(x, at())).toBe(frame());
  const beside = document.elementFromPoint(column.left + 4, at());
  expect(shownMap().contains(beside)).toBe(true);

  // Section: the pointer over the map turns it solid, and a press and a drag move the card.
  await userEvent.hover(shownMap(), { position: { x: 4, y: 10 } });
  await expect.poll(opacity).toBe(1);
  body().scrollTop = 0;
  await userEvent.dragAndDrop(shownMap(), shownMap(), {
    sourcePosition: { x: 4, y: 60 },
    targetPosition: { x: 4, y: 90 },
    steps: 4,
  });
  expect(body().scrollTop).toBeGreaterThan(100);

  // Section: from the keyboard the names turn it solid and go to their section.
  await userEvent.unhover(shownMap());
  await expect.poll(opacity).toBeLessThan(0.8);
  body().scrollTop = 0;
  const stop = () => shownMap().querySelector<HTMLButtonElement>('button[tabindex="0"]');
  await expect.poll(() => stop()?.getAttribute("aria-label")).toBe(SECTIONS[0]);
  frame().focus({ preventScroll: true });
  await inCardBody(TITLE, () =>
    [...document.querySelectorAll<HTMLElement>("[data-export]")].at(-1)?.focus({
      preventScroll: true,
    }),
  );
  await userEvent.keyboard("{Tab}");
  expect(document.activeElement?.getAttribute("aria-label")).toBe(SECTIONS[0]);
  await expect.poll(opacity).toBe(1);
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
  await expect.poll(() => body().scrollTop).toBeGreaterThan(100);

  // Section: with two columns off the maximized card's map has its column, and so has the card restored.
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.setState({ magazineColumns: false });
  await expect.poll(padding).toBe(`${20 + MAP_ROOM - strip()}px`);
  useShellStore.setState({ magazineColumns: true });
  await expect.poll(padding).toBe(`${20 - strip()}px`);
  await resize(RESTORE_LABEL);
  await expect.poll(padding).toBe(`${20 + MAP_ROOM - strip()}px`);
}, 60_000);
