import type { Appearance } from "@shared/preferences";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { MAP_ROOM } from "../../src/renderer/src/cards/fork_cardMiniMapRoom";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import {
  answerStack,
  bodyDrawn,
  inCardBody,
  inShown,
  SHOWN_ENTRY,
  showCard,
  stageAtRest,
} from "./stack";
import { openWindow } from "./window";

/**
 * Intent: the captain's answer to how a Wide card makes room for its mini-map, "Put it behind a
 * configuration setting ... knobs and switches and adjustments ... in the application so that I
 * don't have to keep rebuilding it" (docs/renderer.md, "The card mini-map"). With Grow wide cards
 * to fit the mini-map on, as a fresh home has it, a card at the Wide size is 920 px wide where the
 * window allows and a drawing 750 units wide draws at one unit a pixel or more, as it does on a
 * Wide card with no map; with it off the card is 800 px and the same drawing shrinks beside the
 * map. The switch changes the shown card at once, and a window too narrow for 920 px gives the
 * card what it has. Scroll bars that take room take it from the map's side, never from the
 * drawing. Data: a crewmate's note on the size of a quarterly export's archive.
 */

const TITLE = "The archive is four times larger than the files people read";
const SWITCH = "Grow wide cards to fit the mini-map";
const PARAGRAPH =
  "The quarterly export holds three files: the report as a spreadsheet, the same figures as a printable page, and the raw rows the reviewers asked for last spring. Only the first two are opened.";
const FIGURE =
  '<figure aria-label="Archive size"><svg data-figure viewBox="0 0 750 90" width="100%" role="img" aria-label="Archive size">' +
  '<rect x="1" y="10" width="560" height="30" rx="4" style="fill:var(--accent-dim);stroke:var(--accent)"/>' +
  '<text x="12" y="30">With raw rows: 15 MB</text>' +
  '<rect x="1" y="50" width="150" height="30" rx="4" style="fill:var(--ok-dim);stroke:var(--ok)"/>' +
  '<text x="12" y="70">Without: 6 MB</text></svg><figcaption>The archive before and after</figcaption></figure>';
const BODY = `<h2>Sizes</h2>${FIGURE}${Array.from({ length: 16 }, () => `<p>${PARAGRAPH}</p>`).join("")}`;

const card = () => inShown("[data-response-card]");
/** The card's width as the stage gives it: its surface, borders included. */
const cardWidth = () => Math.round(inShown("[data-card-surface]").getBoundingClientRect().width);
const map = () => document.querySelector<HTMLElement>(`${SHOWN_ENTRY} [data-card-mini-map]`);
const layerSize = () =>
  document.querySelector("[data-card-layer]")?.getAttribute("data-card-size") ?? null;
/** How many pixels one of the drawing's 750 units takes, and the size its document was told. */
const drawn = () =>
  inCardBody(TITLE, () => ({
    scale: (document.querySelector("[data-figure]") as Element).getBoundingClientRect().width / 750,
    told: document.documentElement.getAttribute("data-width"),
  }));

test("a Wide card grows to 920 px for its mini-map and keeps its drawings full size, stays 800 px with the switch off, and follows the switch and the window at once", async () => {
  const home = subscribed(
    await seededHome({ notes: [{ title: TITLE, body: BODY, width: "wide" }] }),
  );
  const read = home["inf:settings:appearance:get"];
  if (!read || typeof read === "function") throw new Error("The home reads no appearance");
  let saved: Appearance = read;
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:settings:appearance:get", () => saved);
  bridge.answer("inf:settings:appearance:set", (appearance) => {
    saved = appearance;
    return saved;
  });
  await page.viewport(1_400, 800);
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await stageAtRest();

  // Section: on in a fresh home, the card takes the map's room on top of its 800 px.
  expect(saved.cardMiniMapWidens).toBeUndefined();
  await expect.poll(() => map() !== null).toBe(true);
  await expect.poll(cardWidth).toBe(800 + MAP_ROOM);
  expect(layerSize()).toBe("wide");
  await expect.poll(async () => (await drawn()).scale).toBeGreaterThanOrEqual(1);
  expect((await drawn()).told).toBe("wide");

  // Section: the switch in Settings, Appearance turns the growing off and on, and the card follows.
  const flip = async (on: boolean) => {
    await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
    await userEvent.click(page.getByRole("tab", { name: "Appearance", exact: true }));
    const toggle = page.getByRole("switch", { name: SWITCH, exact: true });
    await expect.element(toggle).toHaveAttribute("aria-checked", String(!on));
    await userEvent.click(toggle);
    await expect.poll(() => saved.cardMiniMapWidens).toBe(on);
    await userEvent.click(page.getByRole("button", { name: "Back", exact: true }));
    await showCard(TITLE);
    await stageAtRest();
  };
  await flip(false);
  await expect.poll(cardWidth).toBe(800);
  expect(map()).not.toBeNull();
  expect(layerSize()).toBe("wide");
  // 800 px less the map's room leaves the drawing about 85% of its 750 units.
  await expect.poll(async () => (await drawn()).scale).toBeLessThan(0.9);
  expect((await drawn()).scale).toBeGreaterThan(0.8);
  await flip(true);
  await expect.poll(cardWidth).toBe(800 + MAP_ROOM);
  await expect.poll(async () => (await drawn()).scale).toBeGreaterThanOrEqual(1);

  // Section: the first mate turning it off changes the shown card with no reopening.
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  const shown = card();
  useShellStore.getState().setCardMiniMapWidens(false);
  await expect.poll(cardWidth).toBe(800);
  expect(card()).toBe(shown);
  useShellStore.getState().setCardMiniMapWidens(true);
  await expect.poll(cardWidth).toBe(800 + MAP_ROOM);

  // Section: with the map itself off there is no room to grow for.
  useShellStore.getState().setCardMiniMap(false);
  await expect.poll(cardWidth).toBe(800);
  expect(map()).toBeNull();
  useShellStore.getState().setCardMiniMap(true);
  await expect.poll(cardWidth).toBe(800 + MAP_ROOM);

  // Section: a window too narrow for 920 px gives the card what it has, 900 px less the stage's 32 px of air.
  await page.viewport(900, 800);
  await expect.poll(cardWidth).toBe(868);
  expect(layerSize()).toBe("wide");

  // Section: where scroll bars take room, their 12 px strip comes out of the map's room and edge, so the map and the drawing keep their place.
  await page.viewport(1_400, 800);
  await expect.poll(cardWidth).toBe(800 + MAP_ROOM);
  const body = () => inShown("[data-card-body]");
  const mapLeft = () => Math.round((map() as HTMLElement).getBoundingClientRect().left);
  const rested = mapLeft();
  // The window's own mark for bars that take room (design/tokens/scrollbars.css); Linux carries it already.
  document.documentElement.setAttribute("data-bars-take-room", "");
  await expect.poll(() => body().offsetWidth - body().clientWidth).toBe(12);
  expect(getComputedStyle(body()).paddingInlineEnd).toBe(`${20 + MAP_ROOM - 12}px`);
  await stageAtRest();
  expect(mapLeft()).toBe(rested);
  expect(Math.round((map() as HTMLElement).getBoundingClientRect().right)).toBe(
    Math.round(body().getBoundingClientRect().left + body().clientLeft + body().clientWidth),
  );
  await expect.poll(async () => (await drawn()).scale).toBeGreaterThanOrEqual(1);
});
