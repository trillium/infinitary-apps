import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { MAXIMIZE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (the captain, on FORK-916's pull request, with a picture of a maximized Update card): "Move the previous/next
 * card control ... to the right, under the chat/thread area, so the card content takes all the vertical room down to
 * the bottom edge", and (correction) "it was just the full-screen maximized card", not only Zen. A maximized card's
 * surface therefore ends 16 px above the window's foot with the pager inside its foot, at its right.
 */

const TITLE = "Compare the two release plans";
const BODY = Array.from(
  { length: 80 },
  (_, at) => `<p>Part ${at}. The first plan ships the login fix on Tuesday.</p>`,
).join("");

function box(selector: string) {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found || found.getBoundingClientRect().width === 0) return null;
  const at = found.getBoundingClientRect();
  return { left: at.left, top: at.top, width: at.width, bottom: at.bottom };
}

test("a maximized card runs to 16 px above the foot with its pager in its foot, under the thread", {
  timeout: 60000,
}, async () => {
  const home = subscribed(
    await seededHome({
      title: TITLE,
      body: BODY,
      shortTitle: "Keep the old blog addresses",
      ask: "Which release plan should we ship?",
      reply: "I recommend the second plan.",
    }),
  );
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  await page.viewport(1920, 1080);
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await stageAtRest();
  expect(document.documentElement.hasAttribute("data-zen")).toBe(false);
  await userEvent.click(page.getByRole("button", { name: MAXIMIZE_LABEL }));
  await expect.poll(() => document.documentElement.hasAttribute("data-card-maximized")).toBe(true);
  await stageAtRest();
  await expect
    .poll(() => box('[data-card-layer] [data-stage-entry="shown"] [data-card-surface]')?.bottom)
    .toBe(1080 - 16);
  const surface = box('[data-card-layer] [data-stage-entry="shown"] [data-card-surface]');
  const pager = box("[data-card-pager-lane] > div");
  expect(surface?.bottom).toBe(1080 - 16);
  expect(pager).not.toBeNull();
  expect((pager?.bottom ?? Number.POSITIVE_INFINITY) <= (surface?.bottom ?? 0)).toBe(true);
  expect((pager?.left ?? 0) > (surface?.left ?? 0) + (surface?.width ?? 0) / 2).toBe(true);

  // The band is the thread's side alone (its reply slot): the words' column runs to the card's foot, and what a person
  // can see there is the words, not an empty strip.
  const padding = (selector: string) =>
    getComputedStyle(document.querySelector(selector) as HTMLElement).paddingBottom;
  const shown = '[data-card-layer] [data-stage-entry="shown"]';
  expect(document.querySelector(`${shown} [data-card-pair]`)).not.toBeNull();
  expect(padding(`${shown} [data-card-surface]`)).toBe("0px");
  expect(padding(`${shown} [data-card-reply-slot]`)).toBe("36px");
  const words = box(`${shown} [data-card-body]`);
  const middle = box(`${shown} [data-card-middle]`);
  expect(words?.bottom).toBeGreaterThanOrEqual((surface?.bottom ?? 0) - 40);
  // Not clipped: the scroller around the words reaches as low as they do.
  expect(middle?.bottom).toBeGreaterThanOrEqual((words?.bottom ?? 0) - 1);
  // A point in the last pixels under the words, left of the thread, lands on the words themselves.
  const seen = document.elementFromPoint(
    (words?.left ?? 0) + (words?.width ?? 0) / 4,
    (words?.bottom ?? 0) - 6,
  );
  expect(seen?.closest("[data-card-body]")).not.toBeNull();
  const approve = box(`${shown} [data-card-actions] button`);
  expect(approve?.bottom).toBeLessThanOrEqual(pager?.top ?? 0);

  // With the bars away outside Zen the pager is hidden and keeps no band.
  document.documentElement.setAttribute("data-card-bars-away", "");
  expect(padding(`${shown} [data-card-reply-slot]`)).toBe("0px");
  document.documentElement.removeAttribute("data-card-bars-away");
});
