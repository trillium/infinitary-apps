import type { Appearance, ShellPreferences } from "@shared/preferences";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inShown, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-1560's approved plan: "Under html[data-zen], only the card's own rows leave; Zen's edges and message box
 * stay as approved"): in Zen mode a maximized card scrolled down gives up its title rows, and the card layer, the page
 * arrows and the Mac window buttons stay as Zen has them.
 */

const TITLE = "Compare the two release plans";
const BODY = Array.from(
  { length: 60 },
  (_, at) =>
    `<p>Part ${at}. The first plan ships the login fix on Tuesday, and the second waits a week for the billing review so both land together.</p>`,
).join("");

const root = document.documentElement;
const body = () => inShown("[data-card-body]");
const away = () => root.hasAttribute("data-card-bars-away");
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const layerTop = () =>
  (document.querySelector("[data-card-layer]") as HTMLElement).getBoundingClientRect().top;

test("under Zen the bars leave as the card's own rows only: its layer, arrows and window buttons stay", {
  timeout: 30000,
}, async () => {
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
  const buttons: unknown[] = [];
  bridge.answer("inf:window:control", (request) => {
    buttons.push(request);
    return { maximized: false };
  });
  await page.viewport(1571, 985);
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await stageAtRest();
  await userEvent.click(page.getByRole("button", { name: "Zen mode" }));
  await expect.poll(() => root.hasAttribute("data-zen")).toBe(true);
  await stageAtRest();
  const top = layerTop();
  const head = body()
    .closest("[data-stage-entry]")
    ?.querySelector("[data-card-head]") as HTMLElement | null;
  expect(head?.checkVisibility()).toBe(true);

  for (let step = 0; step < 60 && !away(); step++) {
    body().scrollTop += 24;
    await nextFrame();
    await nextFrame();
  }
  expect(away()).toBe(true);
  await stageAtRest();
  expect(head?.checkVisibility()).toBe(false);
  expect(layerTop()).toBe(top);
  const lane = document.querySelector("[data-card-pager-lane]") as HTMLElement;
  expect(getComputedStyle(lane).visibility).not.toBe("hidden");
  expect(JSON.stringify(buttons)).not.toContain("hide-buttons");

  const { useShellStore } = await import("../../src/renderer/src/app/store");
  // Zen turned on with the bars away outside it: the buttons that went out hidden are asked back.
  useShellStore.setState({ zen: !useShellStore.getState().zen });
  await expect.poll(() => root.hasAttribute("data-zen")).toBe(false);
  await expect.poll(away).toBe(false);
  for (let step = 0; step < 60 && !away(); step++) {
    body().scrollTop += 24;
    await nextFrame();
    await nextFrame();
  }
  expect(away()).toBe(true);
  buttons.length = 0;
  useShellStore.setState({ zen: !useShellStore.getState().zen });
  await expect.poll(() => root.hasAttribute("data-zen")).toBe(true);
  await expect.poll(away).toBe(false);
  expect(JSON.stringify(buttons)).toContain("show-buttons");
});
