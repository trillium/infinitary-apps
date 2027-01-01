import type { Appearance, ShellPreferences } from "@shared/preferences";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { MAXIMIZE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-905, part zen-fill, the builder's spec on the approved plan): under html[data-zen] the card and the
 * message box fill the screen. Content stands 16 px from the screen's edges; the message box 12 px from the foot
 * with 24 px above it; the card takes maximizedPlacement in the room above the box; the list (440) stands at the
 * screen's edge with the card between; hiding the columns gives the card the whole width, and hiding the message
 * box lets it run to 16 px from the foot. Measured at 1920 x 1080, 1440 x 900 and 960 x 640.
 */

const TITLE = "Compare the two release plans";
const SHORT = "Keep the old blog addresses";
const BODY = Array.from(
  { length: 80 },
  (_, at) => `<p>Part ${at}. The first plan ships the login fix on Tuesday.</p>`,
).join("");

const root = document.documentElement;
const shell = () => import("../../src/renderer/src/app/store");

/** An element's box in the page, or null when it is not drawn. */
function box(selector: string) {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found || found.getBoundingClientRect().width === 0) return null;
  const at = found.getBoundingClientRect();
  return {
    left: Math.round(at.left),
    top: Math.round(at.top),
    width: Math.round(at.width),
    height: Math.round(at.height),
    bottom: Math.round(at.bottom),
  };
}
const layer = () => box("[data-card-layer]");
const dock = () => box("[data-prompt-dock]");
const list = () => box('[data-view-column="list"]');
/** The card's own surface, which ends at its words when the card is short. */
const surface = () => box('[data-card-layer] [data-stage-entry="shown"] [data-card-surface]');

async function settle() {
  await stageAtRest();
  await new Promise((resolve) => setTimeout(resolve, 150));
  await stageAtRest();
}
const size = async (width: number, height: number) => {
  await page.viewport(width, height);
  await settle();
};

test("in Zen the card, its list column and the message box fill the screen at three sizes", {
  timeout: 90000,
}, async () => {
  const home = subscribed(await seededHome({ title: TITLE, body: BODY, shortTitle: SHORT }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  const read = home["inf:settings:appearance:get"] as Appearance;
  const appearance: Appearance = { ...read, zen: true, zenOffered: true };
  const prefs = home["inf:shell:preferences"] as ShellPreferences;
  bridge.answer("inf:settings:appearance:get", () => appearance);
  bridge.answer("inf:shell:preferences", () => ({ ...prefs, appearance }));
  await page.viewport(1920, 1080);
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await settle();
  await expect.poll(() => root.hasAttribute("data-zen")).toBe(true);
  await settle();

  // Section: 1920 x 1080 - the list at the left edge, the card between it and the right edge.
  expect(list()).toMatchObject({ left: 16, top: 16, width: 440 });
  expect(layer()).toMatchObject({ left: 16 + 440 + 16, top: 16, width: 1432 });
  // The message box's foot stands 12 px above the screen's, and 24 px of air stands between it and the card.
  expect(dock()?.bottom).toBe(1080 - 12);
  expect(dock()?.height).toBe(52);
  const lane = box("[data-card-pager-lane]");
  expect(surface()).toMatchObject({ top: 16 });
  expect((surface()?.bottom ?? 0) + (lane ? lane.height : 0) + 24).toBe(dock()?.top);
  console.log(
    "ZEN1920",
    JSON.stringify({ layer: layer(), dock: dock(), list: list(), lane, surface: surface() }),
  );
  expect(box("[data-last-turn-slot]")).toBeNull();

  // Section: 1440 x 900 - the list folds and the card is the screen less 16 px at each edge.
  await size(1440, 900);
  expect(list()).toBeNull();
  expect(layer()).toMatchObject({ left: 16, top: 16, width: 1408 });
  expect(dock()?.bottom).toBe(900 - 12);

  // Section: 960 x 640.
  await size(960, 640);
  expect(layer()).toMatchObject({ left: 16, top: 16, width: 928 });
  expect(dock()?.bottom).toBe(640 - 12);

  // Section: hiding the columns gives the card 1888 px at 1920 x 1080.
  await size(1920, 1080);
  const { useShellStore } = await shell();
  useShellStore.setState({ sideBySideViews: false });
  await settle();
  expect(list()).toBeNull();
  expect(layer()).toMatchObject({ left: 16, top: 16, width: 1888 });
  expect(dock()?.bottom).toBe(1080 - 12);

  // Section: hiding the message box (a maximized card puts it aside) lets the card run to 16 px from the foot.
  await userEvent.click(page.getByRole("button", { name: MAXIMIZE_LABEL }));
  await settle();
  expect(root.hasAttribute("data-card-maximized")).toBe(true);
  expect(layer()).toMatchObject({ left: 16, top: 16, width: 1888 });
  const maxLane = box("[data-card-pager-lane]");
  expect((surface()?.bottom ?? 0) + (maxLane?.height ?? 0)).toBe(1080 - 16);

  // Section: a short card ends at its words.
  await userEvent.keyboard("{Escape}");
  await settle();
  await showCard(SHORT);
  await settle();
  expect((surface()?.height ?? 0) < 400).toBe(true);
});
