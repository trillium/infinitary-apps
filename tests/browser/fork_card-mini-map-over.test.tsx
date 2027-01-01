import { expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { mapEdge } from "../../src/renderer/src/cards/fork_CardMiniMap";
import { MAP_EDGE, MAP_ROOM, MAP_WIDTH } from "../../src/renderer/src/cards/fork_cardMiniMapRoom";
import { COLUMNS_MARK, columnsIn } from "../../src/renderer/src/cards/fork_magazineReadingAnchor";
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
/** One move of the real pointer at a place in the card's window, which the browser shows in a frame it may draw smaller. */
const mouse = (
  type: "mouseMoved" | "mousePressed" | "mouseReleased",
  at: { x: number; y: number },
) => {
  const shownIn = window.frameElement?.getBoundingClientRect();
  const scale = shownIn ? shownIn.width / window.innerWidth : 1;
  return cdp().send("Input.dispatchMouseEvent", {
    type,
    x: (shownIn?.left ?? 0) + at.x * scale,
    y: (shownIn?.top ?? 0) + at.y * scale,
    button: "left",
    buttons: type === "mouseReleased" ? 0 : 1,
    clickCount: 1,
  });
};
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const padding = () => getComputedStyle(body()).paddingInlineEnd;
const opacity = () => Number(getComputedStyle(shownMap()).opacity);
const barsAway = () => document.documentElement.hasAttribute("data-card-bars-away");
/** The card is drawn in from its old edges as its bars leave, and takes no press past them meanwhile. */
const edgesIn = () =>
  Promise.all(
    inShown("[data-card-surface]")
      .getAnimations()
      .map((each) => each.finished),
  );
/** Back to the card's top, where its bars stand in their place again, and the map under them. */
const toTop = async () => {
  body().scrollTop = 0;
  await expect.poll(barsAway).toBe(false);
  await edgesIn();
};
/** The strip a scroll bar takes where bars take room, which the body's padding gives up (`--bar-room`). */
const strip = () => MAP_EDGE - mapEdge(document.documentElement);
/** The width the card's words have: the body's own less its usual 20 px at each end. */
const wholeWidth = () => body().offsetWidth - 40;

/**
 * The body's padding at its end as two columns turn on, before the browser lays the card out: a
 * second change of width after it would move the part being read out of view (the card-maximize journey).
 */
const endAsColumnsTurnOn = () =>
  new Promise<string>((resolve) => {
    const marks = new MutationObserver(() => {
      if (columnsIn(body()) !== 2) return;
      marks.disconnect();
      resolve(padding());
    });
    marks.observe(body(), { childList: true, subtree: true, attributeFilter: [COLUMNS_MARK] });
  });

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
  const end = endAsColumnsTurnOn();
  await resize(MAXIMIZE_LABEL);
  expect(await end, "the words widen once, as the card maximizes").toBe(`${20 - strip()}px`);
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
  const link = await inCardBody(TITLE, () => {
    // The first one in the second column, whose end the map lies over.
    const places = [...document.querySelectorAll("[data-export]")].map((each) => {
      const { left, top, width, height } = each.getBoundingClientRect();
      return { left, top, width, height };
    });
    const end = Math.max(...places.map((each) => each.left));
    return places.find((each) => each.left > end - 1);
  });
  if (!link) throw new Error("The card's second column draws no link");
  const column = box(shownMap());
  const x = box(frame()).left + link.left + link.width / 2;
  expect(x, "the link stands under the map's column").toBeGreaterThan(column.left);
  // As the card's bars leave, its words stand lower in the body at once; the link keeps its press before the map is read again.
  const UNDER_THE_NAMES = 180;
  body().scrollTop += box(frame()).top + link.top - UNDER_THE_NAMES;
  await nextFrame();
  await nextFrame();
  expect(barsAway()).toBe(true);
  expect(box(frame()).top + link.top).toBeCloseTo(UNDER_THE_NAMES, 0);
  expect(document.elementFromPoint(x, UNDER_THE_NAMES + link.height / 2)).toBe(frame());

  /** What takes the pointer at the link's middle, and at the map's other edge beside it, with the link `down` px under the map's top. */
  const pressedWith = async (down: number) => {
    const off = () => box(frame()).top + link.top - (box(shownMap()).top + down);
    // The bars coming back or leaving moves the map's top, so the link is brought there in turns.
    for (let turn = 0; turn < 5 && Math.abs(off()) > 1; turn++) {
      body().scrollTop += off();
      await nextFrame();
      await nextFrame();
    }
    expect(Math.abs(off()), `the link ${down} px down`).toBeLessThanOrEqual(1);
    await edgesIn();
    const y = box(frame()).top + link.top + link.height / 2;
    return {
      link: document.elementFromPoint(x, y),
      beside: document.elementFromPoint(column.left + 4, y),
    };
  };
  // A section's name on the map keeps its own press, so the link is brought past them in turn.
  let clear = 0;
  for (let down = 4; down + link.height < column.height; down += 12) {
    const at = await pressedWith(down);
    expect(shownMap().contains(at.beside), `beside the link ${down} px down`).toBe(true);
    if (at.link === frame()) clear++;
    else
      expect(
        at.link?.closest("[data-card-mini-map-names] button"),
        `${down} px down`,
      ).not.toBeNull();
  }
  expect(clear).toBeGreaterThan(0);

  // Section: the pointer over the map turns it solid, and a press and a drag move the card.
  await userEvent.hover(shownMap(), { position: { x: 4, y: 10 } });
  await expect.poll(opacity).toBe(1);
  await toTop();
  const at = { x: box(shownMap()).left + 4, y: box(shownMap()).top + 60 };
  await mouse("mouseMoved", at);
  await mouse("mousePressed", at);
  const pressed = body().scrollTop;
  expect(pressed).toBeGreaterThan(100);
  // The bars leave on that press and take the map's top up with them; the drag goes on from where the pointer is.
  await nextFrame();
  await nextFrame();
  for (let down = 10; down <= 30; down += 10) await mouse("mouseMoved", { ...at, y: at.y + down });
  expect(body().scrollTop).toBeGreaterThan(pressed + 100);
  await mouse("mouseReleased", { ...at, y: at.y + 30 });

  // Section: from the keyboard the names turn it solid and go to their section.
  await userEvent.unhover(shownMap());
  await expect.poll(opacity).toBeLessThan(0.8);
  await toTop();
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
