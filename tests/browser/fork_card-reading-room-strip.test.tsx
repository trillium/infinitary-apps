import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inShown, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

// FORK-1560, the captain: the "Infinitari Apps Fork line, doesn't need to be there either when we scroll". With a
// thread beside the card the buttons stand in its pane and the line has a row of its own.

const TITLE = "Compare the two launch plans";
const body = () => inShown("[data-card-body]");
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const seen = (selector: string) => inShown(selector).checkVisibility({ visibilityProperty: true });
/** The air between the words' foot and the card's: what a row under them still takes. */
const PAGER_BAND = 36;
/** Less the band a maximized card keeps for its pager (fork_zenFill.css), which the words never reach. */
const under = () =>
  inShown("[data-card-surface]").getBoundingClientRect().bottom -
  body().getBoundingClientRect().bottom -
  PAGER_BAND;

async function scrollBy(distance: number): Promise<void> {
  for (let gone = 0; gone < Math.abs(distance); gone += 12) {
    body().scrollTop += Math.sign(distance) * 12;
    await nextFrame();
    await nextFrame();
  }
}

test("the fork line leaves with its whole row when it stands alone under the words", {
  timeout: 30000,
}, async () => {
  const home = subscribed(await seededHome({ title: TITLE }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:window:control", { maximized: false });
  await page.viewport(1571, 985);
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await stageAtRest();
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await stageAtRest();
  await expect.poll(() => seen("[data-card-thread]")).toBe(true);
  expect(seen("[data-card-facts]")).toBe(true);

  await scrollBy(400);
  expect(inShown("[data-card-facts]").checkVisibility()).toBe(false);
  expect(under()).toBeLessThan(2);

  await scrollBy(-60);
  expect(seen("[data-card-facts]")).toBe(true);
});
