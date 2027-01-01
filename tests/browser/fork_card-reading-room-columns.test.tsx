import type { Appearance, ShellPreferences } from "@shared/preferences";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inCardBody, inShown, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-1560's approved plan, part 1, "Two columns": "the page height it sends must be the height with the bars
 * away, so the columns are not cut again in the middle of a scroll"): a maximized card in two columns is cut once, at
 * the height the body has with the bars away, and the cuts stay where they are as the bars leave.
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

/** Runs in the body's frame: where every cut of its columns sits in the page. */
const cuts = () =>
  [...document.querySelectorAll("[data-inf-band-break]")].map((marker) =>
    Math.round(marker.getBoundingClientRect().top + scrollY),
  );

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
    .poll(async () => (await inCardBody(TITLE, cuts)).length, { timeout: 15_000 })
    .toBeGreaterThan(2);
}

test("the cuts of a maximized card's two columns stay put when the bars step aside", {
  timeout: 30000,
}, async () => {
  await openMaximized();
  const before = await inCardBody(TITLE, cuts);
  const inSight = body().clientHeight;
  expect(away()).toBe(false);

  for (let step = 0; step < 40 && !away(); step++) {
    body().scrollTop += 24;
    await nextFrame();
    await nextFrame();
  }
  expect(away()).toBe(true);
  await stageAtRest();
  await nextFrame();
  expect(await inCardBody(TITLE, cuts)).toEqual(before);
  // A piece is two columns of the cleared screen, so it is cut further apart than the body in sight allowed.
  const apart = (before[1] as number) - (before[0] as number);
  expect(apart).toBeGreaterThan(inSight);
  expect(apart).toBeLessThanOrEqual(body().clientHeight);

  // A window of another size takes the bars back, so the next cut is made at that window's height, not the old one.
  await page.viewport(1571, 800);
  await expect.poll(away).toBe(false);
  await stageAtRest();
  const [first, second] = await inCardBody(TITLE, cuts);
  expect((second as number) - (first as number)).toBeLessThanOrEqual(window.innerHeight);
});
