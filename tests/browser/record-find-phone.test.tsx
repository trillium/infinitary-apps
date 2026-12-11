import { CREWMATE_WORDS } from "@shared/crewTranscript";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { CREWMATE_FILES_TASK as TASK_ID } from "../fixtures/crewmateTabFiles";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { intersects, within } from "./layout";
import { inShown, SHOWN_ENTRY, stageAtRest } from "./stack";
import { openWindow } from "./window";

/** A word of the seeded task's title, which its record and its Crewmate tab both show. */
const WORDS = "toggle";

/** The width the field's words take, in the field's own font. */
function wordsWidth(field: HTMLInputElement): number {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) throw new Error("The page draws no canvas");
  context.font = getComputedStyle(field).font;
  return context.measureText(field.value).width;
}

/**
 * Opens Find in this card on the shown record's head by a press, types the
 * words and checks they fit, every part of the field lies inside it, and
 * none meets a button the head keeps beside it: the pin, Maximize and Hide.
 */
async function findHasRoom(head: string, corner: (string | null)[]): Promise<void> {
  await userEvent.click(inShown("[data-card-find-button]"));
  await expect
    .poll(() => document.querySelector(`${SHOWN_ENTRY} [data-card-find-field]`))
    .not.toBeNull();
  const words = inShown("[data-card-find-field]") as HTMLInputElement;
  // The press puts the caret in the field, so the words go where a person types them.
  await expect.poll(() => document.activeElement).toBe(words);
  await userEvent.keyboard(WORDS);
  expect(words.value).toBe(WORDS);
  await expect.poll(() => inShown("[data-card-find-count]").textContent).not.toBe("");

  const chrome = inShown(head);
  const field = inShown("[data-card-find]").getBoundingClientRect();
  const buttons = [...chrome.querySelectorAll<HTMLElement>("button")]
    .filter((button) => !button.closest("[data-card-find]"))
    .map((button) => ({
      name: button.getAttribute("aria-label"),
      box: button.getBoundingClientRect(),
    }));
  expect(
    buttons.map((button) => button.name),
    "the head keeps its corner buttons",
  ).toEqual(corner);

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
    for (const button of buttons)
      expect(intersects(box, button.box), `the ${name} is clear of ${button.name}`).toBe(false);
  }
  expect(within(field, chrome.getBoundingClientRect()), "the field stays in the head").toEqual([]);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);

  await userEvent.click(inShown("[data-card-find-close]"));
  await expect.poll(() => document.querySelector(`${SHOWN_ENTRY} [data-card-find]`)).toBeNull();
}

// Source: FORK-207's goal, from FORK-179's review. In the web view at 402 px the task record's
// head and the Crewmate tab's head kept the find field beside the status pill, the pin and the
// corner buttons: the typed words got no room, and Previous, Next and Close were drawn over them.
test("at a phone's width Find in the task record's and Crewmate tab's heads has room to type, its parts inside it and clear of the corner", async () => {
  await page.viewport(402, 874);
  await openWindow(fakeBridge(subscribed(await seededHome())));
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  const { HOLD_LIMIT_MS } = await import("../../src/renderer/src/app/stage/CardLayer");

  useShellStore.getState().openRecord(TASK_ID);
  // This page serves no record body frame, so the record shows at the stage's hold limit.
  await expect
    .poll(() => document.querySelector(`${SHOWN_ENTRY} [data-record-pin]`), {
      timeout: 2 * HOLD_LIMIT_MS,
    })
    .not.toBeNull();
  await stageAtRest();
  const pin = inShown("[data-record-pin]").getAttribute("aria-label");
  await findHasRoom("[data-record-chrome]", [pin, "Maximize card", "Hide"]);

  useShellStore.getState().openCrewmateView(TASK_ID);
  await expect.element(page.getByRole("textbox", { name: CREWMATE_WORDS.field })).toBeVisible();
  await stageAtRest();
  await findHasRoom("[data-task-crewmate] [data-record-chrome]", ["Maximize card", "Hide"]);
});
