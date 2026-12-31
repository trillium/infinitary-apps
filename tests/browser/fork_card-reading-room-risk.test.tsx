import type { RiskAssessment } from "@shared/risk";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inCardBody, inShown, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-1560's approved plan, part 1, "Title": "draws the title, revised, asked and unsafe-data lines as the
 * first block inside [data-card-body]", and the two-columns scenario's "Maximize from the top keeps the title in
 * sight"): a merge card's risk chart is chrome at the body's top, and the spacer it floats over is not reading flow.
 * Maximizing such a card from its top must keep the title and the chart in the body's sight, at scrollTop 0.
 */

const TITLE = "Compare the two release plans";
const PARAGRAPH =
  "I recommend the second plan: it keeps billing and login in one release, so people sign in once and see one set of changes, and the support team answers one question instead of two, which is the whole point of the change.";
const BODY = Array.from(
  { length: 40 },
  (_, at) => `<h3>Part ${at}</h3><p>${PARAGRAPH} (${at})</p><p>${PARAGRAPH} (${at})</p>`,
).join("");
const RISK: RiskAssessment = {
  declared: {
    blast: { level: "high", why: "The stage, the store and every test that reads widths" },
    behavior: { level: "high", why: "Every card opens wider than before" },
    undo: { level: "medium", why: "Saved widths are rewritten by a migration" },
    evidence: { level: "medium", why: "Tests pass; the narrow window was not photographed" },
    sensitivity: { level: "medium", why: "Rewrites saved card widths" },
    novelty: { level: "medium", why: "A new width rule beside the old" },
    deps: { level: "low", why: "Nothing added" },
  },
};

const body = () => inShown("[data-card-body]");

test("maximizing a card with a risk chart keeps its title and chart in the body's sight", {
  timeout: 45000,
}, async () => {
  const home = subscribed(await seededHome({ title: TITLE, body: BODY, risk: RISK }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:window:control", { maximized: false });
  await page.viewport(1571, 985);
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await stageAtRest();
  await expect
    .poll(() => document.querySelector('[data-stage-entry="shown"] [data-risk-chart]') !== null)
    .toBe(true);
  // A fresh spacer node stops a bridge that counts the chrome's spacer as a part from passing;
  // the first words below it stay the card's top.
  await inCardBody(TITLE, () => {
    const old = document.querySelector("body > [data-inf-inset]");
    if (!old) throw new Error("The risk card body has no inset spacer");
    old.replaceWith(old.cloneNode(true));
  });
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await stageAtRest();
  await expect
    .poll(
      async () =>
        await inCardBody(TITLE, () => document.querySelectorAll("[data-inf-band-break]").length),
      { timeout: 15_000 },
    )
    .toBeGreaterThan(2);
  await new Promise<void>((resolve) => setTimeout(resolve, 600));
  await expect.poll(() => body().scrollTop).toBe(0);
  const box = body().getBoundingClientRect();
  const inside = (element: Element | null) => {
    if (!element?.checkVisibility()) return false;
    const rect = element.getBoundingClientRect();
    return rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1;
  };
  expect(inside(inShown("[data-card-title]"))).toBe(true);
  expect(inside(inShown("[data-risk-chart]"))).toBe(true);

  // A card scrolled into before Maximize and then maximized again from its top must not keep the
  // part the bridge remembered the first time.
  const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const settle = async () => {
    await stageAtRest();
    await nextFrame();
    await nextFrame();
    await new Promise<void>((resolve) => setTimeout(resolve, 400));
  };
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await settle();
  body().scrollTop = 180;
  await nextFrame();
  await nextFrame();
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await settle();
  await expect
    .poll(
      async () =>
        await inCardBody(TITLE, () => document.querySelectorAll("[data-inf-band-break]").length),
      { timeout: 15_000 },
    )
    .toBeGreaterThan(2);
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await settle();
  body().scrollTop = 0;
  await nextFrame();
  await nextFrame();
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await settle();
  await expect
    .poll(
      async () =>
        await inCardBody(TITLE, () => document.querySelectorAll("[data-inf-band-break]").length),
      { timeout: 15_000 },
    )
    .toBeGreaterThan(2);
  await new Promise<void>((resolve) => setTimeout(resolve, 600));
  await expect.poll(() => body().scrollTop).toBe(0);
  const boxAgain = body().getBoundingClientRect();
  const insideAgain = (element: Element | null) => {
    if (!element?.checkVisibility()) return false;
    const rect = element.getBoundingClientRect();
    return rect.top >= boxAgain.top - 1 && rect.bottom <= boxAgain.bottom + 1;
  };
  expect(insideAgain(inShown("[data-card-title]"))).toBe(true);
  expect(insideAgain(inShown("[data-risk-chart]"))).toBe(true);
});
