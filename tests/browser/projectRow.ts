/**
 * The top bar's project row as a browser test reads it
 * (docs/project-focus.md): the row, the +N pill's menu and what else the bar
 * holds, and whether a finger lands on each.
 */

import { expect } from "vitest";
import { page, userEvent } from "vitest/browser";

export const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];

export function one(selector: string): HTMLElement {
  const [found] = all(selector);
  if (!found) throw new Error(`The window drew no ${selector}`);
  return found;
}

export const press = (selector: string) => userEvent.click(page.elementLocator(one(selector)));

export const phase = () => one("[data-project-focus]").dataset.projectFocus;

export const nameOf = (element: HTMLElement) =>
  element.getAttribute("aria-label") ?? element.textContent ?? "";

type Place = "middle" | "start" | "end" | "top";

/** The places on a control a finger may land that something else takes, or none. */
export function taken(
  control: HTMLElement,
  places: readonly Place[] = ["middle", "start", "end", "top"],
): string[] {
  const { left, right, top, bottom } = control.getBoundingClientRect();
  const [x, y] = [(left + right) / 2, (top + bottom) / 2];
  const at: Record<Place, [number, number]> = {
    middle: [x, y],
    start: [left + 6, y],
    end: [right - 6, y],
    top: [x, top + 3],
  };
  return places.flatMap((place) => {
    const hit = document.elementFromPoint(...at[place])?.closest<HTMLElement>("button");
    return hit === control ? [] : [`${place} by ${hit ? nameOf(hit) : "nothing to press"}`];
  });
}

/** The row and the bar's buttons at rest: no glide or fade still plays. */
export async function atRest() {
  await expect
    .poll(() =>
      one("[data-topbar]")
        .getAnimations({ subtree: true })
        .filter((animation) => animation.playState !== "finished"),
    )
    .toEqual([]);
}

/** Opens the +N pill's menu and answers it, once it is drawn. */
export async function openMore(): Promise<HTMLElement> {
  await press("[data-project-focus-more]");
  await expect.poll(() => all("[data-project-focus-menu]")).toHaveLength(1);
  return one("[data-project-focus-menu]");
}

/** The projects the +N pill's menu lists, in order. */
export const menuItems = (menu: HTMLElement) => [...menu.querySelectorAll<HTMLElement>("button")];
