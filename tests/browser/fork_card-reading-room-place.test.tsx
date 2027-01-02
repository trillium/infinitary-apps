import type { Appearance, ShellPreferences } from "@shared/preferences";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inCardBody, inShown, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-1560's approved plan, "The rule"): "Counting starts once the card has drawn and come to rest, so
 * restoring a reading place hides nothing", and the Title step draws "the title, revised, asked and unsafe-data lines
 * as the first block inside [data-card-body]", which the person scrolls away, not Maximize. The frame of a two-column card puts the place back after a size change by writing the body's
 * scrollTop, which is not the person scrolling: it takes no bar away, and a place at the card's top keeps the title.
 */

const TITLE = "Compare the two release plans";
const PARAGRAPH =
  "I recommend the second plan: it keeps billing and login in one release, so people sign in once and see one set of changes, and the support team answers one question instead of two, which is the whole point of the change.";
const BODY = Array.from(
  { length: 40 },
  (_, at) => `<h3>Part ${at}</h3><p>${PARAGRAPH} (${at})</p><p>${PARAGRAPH} (${at})</p>`,
).join("");

const body = () => inShown("[data-card-body]");
const away = () => document.documentElement.hasAttribute("data-card-bars-away");
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function openMaximized(): Promise<void> {
  const home = subscribed(await seededHome({ title: TITLE, body: BODY }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  const read = home["inf:settings:appearance:get"] as Appearance;
  let appearance: Appearance = { ...read, defaultCardSize: "maximized" };
  const prefs = home["inf:shell:preferences"] as ShellPreferences;
  bridge.answer("inf:settings:appearance:get", () => appearance);
  bridge.answer("inf:shell:preferences", () => ({ ...prefs, appearance }));
  bridge.answer("inf:settings:appearance:set", (next) => {
    appearance = next as Appearance;
    return appearance;
  });
  bridge.answer("inf:window:control", { maximized: false });
  await page.viewport(1571, 985);
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await stageAtRest();
  await expect
    .poll(
      async () =>
        await inCardBody(TITLE, () => document.querySelectorAll("[data-inf-band-break]").length),
      { timeout: 15_000 },
    )
    .toBeGreaterThan(2);
}

test("the frame putting a card's reading place back is not the person scrolling, so it hides no bar", {
  timeout: 30000,
}, async () => {
  await openMaximized();
  expect(away()).toBe(false);
  const frame = inShown("[data-card-body] iframe") as HTMLIFrameElement;
  const { keepMagazinePlace } = await import(
    "../../src/renderer/src/cards/fork_magazineReadingAnchor"
  );
  // Maximizing a card read from its top: the frame's first lines are the card's top, so the title stays in sight.
  expect(body().scrollTop).toBe(0);
  keepMagazinePlace(frame, 12, true);
  await nextFrame();
  expect(body().scrollTop).toBe(0);
  expect(body().querySelector("[data-card-title]")?.checkVisibility()).toBe(true);
  // A place read before the page heard of the two columns is the one kept at the change before: it moves nothing.
  keepMagazinePlace(frame, 1_400, false);
  await nextFrame();
  expect(body().scrollTop).toBe(0);
  keepMagazinePlace(frame, 1_400, true);
  await nextFrame();
  await nextFrame();
  await nextFrame();
  expect(body().scrollTop).toBeGreaterThan(1_000);
  expect(away()).toBe(false);
});
