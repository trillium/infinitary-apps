/**
 * Find in this card's field as a person meets it at a phone's width, read
 * from the shown stack entry: room for the typed words, every part inside the
 * field, and nothing drawn over the buttons the head keeps beside it.
 */

import * as m from "@shared/i18n/messages.generated";
import { expect } from "vitest";
import { userEvent } from "vitest/browser";
import { intersects, within } from "./layout";
import { inShown, pickFromCardMenu, SHOWN_ENTRY } from "./stack";

/** A button the head keeps beside the find field, by its accessible name and box. */
export type HeadButton = { name: string | null; box: DOMRect };

/** The width the field's words take, in the field's own font. */
function wordsWidth(field: HTMLInputElement): number {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) throw new Error("The page draws no canvas");
  context.font = getComputedStyle(field).font;
  return context.measureText(field.value).width;
}

/**
 * Opens Find in this card on the shown entry from the card's ⋯ menu and types
 * `words` where the caret lands, then waits for the field's count.
 */
export async function typeInFind(words: string): Promise<void> {
  await pickFromCardMenu(m.uiCardFind());
  await expect
    .poll(() => document.querySelector(`${SHOWN_ENTRY} [data-card-find-field]`))
    .not.toBeNull();
  const field = inShown("[data-card-find-field]") as HTMLInputElement;
  // The pick puts the caret in the field, so the words go where a person types them.
  await expect.poll(() => document.activeElement).toBe(field);
  await userEvent.keyboard(words);
  expect(field.value).toBe(words);
  await expect.poll(() => inShown("[data-card-find-count]").textContent).not.toBe("");
}

/** The buttons in `head` that `besides` does not hold, as the head draws them now. */
export function buttonsOutside(head: HTMLElement, besides: HTMLElement): HeadButton[] {
  return [...head.querySelectorAll<HTMLElement>("button")]
    .filter((button) => !besides.contains(button))
    .map((button) => ({
      name: button.getAttribute("aria-label"),
      box: button.getBoundingClientRect(),
    }));
}

/**
 * The open field's typed words fit in it, its icon, words, count, Previous,
 * Next and Close lie inside it and clear of each of `corner`, the field stays
 * in `holder`, which a failure names as `place`, and the page does not scroll
 * sideways.
 */
export function expectFindHasRoom(corner: HeadButton[], holder: HTMLElement, place: string): void {
  const words = inShown("[data-card-find-field]") as HTMLInputElement;
  const field = inShown("[data-card-find]").getBoundingClientRect();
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
  expect(within(field, holder.getBoundingClientRect()), `the field stays ${place}`).toEqual([]);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);
}
