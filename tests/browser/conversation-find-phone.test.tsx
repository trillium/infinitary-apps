import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { intersects, within } from "./layout";
import { inShown, SHOWN_ENTRY, stageAtRest } from "./stack";
import { openWindow } from "./window";

/** The width the field's words take, in the field's own font. */
function wordsWidth(field: HTMLInputElement): number {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) throw new Error("The page draws no canvas");
  context.font = getComputedStyle(field).font;
  return context.measureText(field.value).width;
}

// Source: FORK-179's goal. In the web view at 402 px, opening Find in this card on the
// conversation left the find field about 5 px wide beside the heading and its pills, its
// icon and buttons drawn over the card's Maximize and Hide.
test("at a phone's width the conversation's find field has room to type, its parts inside it and clear of the corner", async () => {
  await page.viewport(402, 874);
  await openWindow(fakeBridge(subscribed(freshHome())));
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.getState().openConversation();
  await expect
    .poll(() => document.querySelector(`${SHOWN_ENTRY} [data-conversation]`))
    .not.toBeNull();
  await stageAtRest();

  await userEvent.click(inShown("[data-card-find-button]"));
  await expect
    .poll(() => document.querySelector(`${SHOWN_ENTRY} [data-card-find-field]`))
    .not.toBeNull();
  const words = inShown("[data-card-find-field]") as HTMLInputElement;
  // The press puts the caret in the field, so the words go where a person types them.
  await expect.poll(() => document.activeElement).toBe(words);
  await userEvent.keyboard("the page");
  expect(words.value).toBe("the page");
  await expect.poll(() => inShown("[data-card-find-count]").textContent).not.toBe("");

  const head = inShown("[data-card-head]");
  const line = inShown("[data-card-head-line]");
  const field = inShown("[data-card-find]").getBoundingClientRect();
  const corner = [...head.querySelectorAll<HTMLElement>("button")]
    .filter((button) => !line.contains(button))
    .map((button) => ({
      name: button.getAttribute("aria-label"),
      box: button.getBoundingClientRect(),
    }));
  expect(
    corner.map((button) => button.name),
    "the corner keeps Maximize and Hide",
  ).toEqual(["Maximize card", "Hide"]);

  expect(
    words.getBoundingClientRect().width,
    "the words fit inside the field",
  ).toBeGreaterThanOrEqual(wordsWidth(words));
  const parts = {
    icon: inShown("[data-card-find]").firstElementChild as HTMLElement,
    words,
    count: inShown("[data-card-find-count]"),
    previous: inShown("[data-card-find-previous]"),
    next: inShown("[data-card-find-next]"),
    close: inShown("[data-card-find-close]"),
  };
  for (const [name, part] of Object.entries(parts)) {
    const box = part.getBoundingClientRect();
    expect(within(box, field), `the ${name} lies inside the field`).toEqual([]);
    for (const button of corner)
      expect(intersects(box, button.box), `the ${name} is clear of ${button.name}`).toBe(false);
  }
  expect(within(field, line.getBoundingClientRect()), "the field stays on the head's line").toEqual(
    [],
  );
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(402);
});
