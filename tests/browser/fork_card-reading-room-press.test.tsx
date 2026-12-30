import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inCardBody, inShown, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

// FORK-1560, the captain: "The card title and stuff don't need to remain at the top once we scroll down". They press
// Maximize and read on at once, with focus still on the size button and the place Maximize holds still held.

const TITLE = "Compare the two launch plans";
const body = () => inShown("[data-card-body]");
const away = () => document.documentElement.hasAttribute("data-card-bars-away");
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

test("the bars leave right after Maximize is pressed, and the reading place stays", {
  timeout: 30000,
}, async () => {
  const home = subscribed(
    await seededHome({ titles: [TITLE, "Pick the release window"], parts: 60 }),
  );
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:window:control", { maximized: false });
  await page.viewport(1571, 985);
  await openWindow(bridge);
  // These readings are of one column; two columns, on by default, have their own tests (fork_card-reading-room-columns).
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.setState({ magazineColumns: false });
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await expect.poll(() => body().scrollHeight).toBeGreaterThan(2_000);
  await stageAtRest();
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await stageAtRest();
  await nextFrame();
  await nextFrame();

  for (let step = 0; step < 25; step++) {
    body().scrollTop += 12;
    await nextFrame();
    await nextFrame();
  }
  expect(away()).toBe(true);
  expect(body().scrollTop).toBe(300);

  // Section: restoring the size with the bars away keeps the first line in sight.
  body().scrollTop = 900;
  await nextFrame();
  await nextFrame();
  const firstPart = () =>
    inCardBody(
      TITLE,
      (at: number) =>
        [...document.querySelectorAll<HTMLElement>("[data-part]")].find(
          (part) => part.getBoundingClientRect().bottom > at,
        )?.dataset.part,
      body().getBoundingClientRect().top -
        inShown("[data-card-body] iframe").getBoundingClientRect().top,
    );
  const seenFirst = await firstPart();
  bridge.push("inf:keyboard:command", { command: "cards.maximize" });
  await expect.poll(away).toBe(false);
  await stageAtRest();
  await expect.poll(firstPart).toBe(seenFirst);
});
