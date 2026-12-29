import type { Appearance, ShellPreferences } from "@shared/preferences";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inCardBody, inShown, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-1560's approved plan: "The line being read never moves", "the top of the card ... brings them back"):
 * the frame of a two-column card putting the reading place back after a size change writes the body's scrollTop
 * itself, and that is not the person scrolling down, so it takes no bar away. card-maximize's paging step found it.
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

test("the frame putting a card's reading place back is not the person scrolling, so it hides no bar", async () => {
  await openMaximized();
  expect(away()).toBe(false);
  const frame = inShown("[data-card-body] iframe") as HTMLIFrameElement;
  const { keepMagazinePlace } = await import(
    "../../src/renderer/src/cards/fork_magazineReadingAnchor"
  );
  keepMagazinePlace(frame, 1_400);
  await nextFrame();
  await nextFrame();
  await nextFrame();
  expect(body().scrollTop).toBeGreaterThan(1_000);
  expect(away()).toBe(false);
});
