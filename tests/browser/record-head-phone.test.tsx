import { CREWMATE_WORDS } from "@shared/crewTranscript";
import { SMALLEST_WINDOW } from "@shared/smallestWindow";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { CREWMATE_FILES_TASK as TASK_ID } from "../fixtures/crewmateTabFiles";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { intersects, within } from "./layout";
import { inShown, SHOWN_ENTRY, stageAtRest } from "./stack";
import { openWindow } from "./window";

/** How many lines `element`'s words are drawn on, read from the boxes the browser draws them in. */
function linesOf(element: HTMLElement): number {
  const words = document.createRange();
  words.selectNodeContents(element);
  return new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size;
}

const middle = (box: DOMRect) => box.y + box.height / 2;

/** The shown head's pill, status reason and key, and the buttons beside them. */
function headParts(head: string) {
  const chrome = inShown(head);
  const part = (selector: string) => {
    const found = chrome.querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`The head draws no ${selector}`);
    return found;
  };
  const key = part("[data-record-key]");
  return {
    chrome,
    pill: part("[data-record-status]"),
    reason: part("[data-record-status-reason]"),
    key,
    corner: [...chrome.querySelectorAll<HTMLElement>("button")].filter(
      (button) => !key.contains(button),
    ),
  };
}

/**
 * Reads the shown head at rest: its status reason on one line, its key drawn
 * whole, the pill level with the corner's buttons, none of them over a button
 * or out of the head, and the page with no sideways scroll.
 */
function readsWhole(head: string): void {
  const { chrome, pill, reason, key, corner } = headParts(head);
  expect(
    corner.some((button) => button.matches("[data-card-leave]")),
    "the head keeps its corner",
  ).toBe(true);
  expect(reason.textContent, "the head shows a status reason").not.toBe("");
  expect(linesOf(reason), "the status reason reads on one line").toBe(1);
  expect(key.clientWidth, "the key is drawn").toBeGreaterThan(0);
  expect(key.scrollWidth, "the key is drawn whole").toBeLessThanOrEqual(key.clientWidth);
  const first = corner[0]?.getBoundingClientRect();
  if (!first) throw new Error("The head draws no corner buttons");
  expect(
    Math.abs(middle(pill.getBoundingClientRect()) - middle(first)),
    "the pill is level with the corner's buttons",
  ).toBeLessThanOrEqual(0.5);
  for (const [name, part] of Object.entries({ pill, reason, key })) {
    const box = part.getBoundingClientRect();
    expect(within(box, chrome.getBoundingClientRect()), `the ${name} stays in the head`).toEqual(
      [],
    );
    for (const button of corner)
      expect(
        intersects(box, button.getBoundingClientRect()),
        `the ${name} is clear of ${button.getAttribute("aria-label")}`,
      ).toBe(false);
  }
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);
}

async function showRecord(): Promise<void> {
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
}

// Source: FORK-229's goal, filed from FORK-207. In the web view at 402 px the head of a task
// waiting on a decision card drew its status reason in a 41.5 px column beside the pill, a word
// a line with "decision" broken in two, and its task key at 0 px; the Crewmate tab's head too.
test("at a phone's width a task record's head shows its status reason readably and its key whole", async () => {
  await page.viewport(402, 874);
  await openWindow(fakeBridge(subscribed(await seededHome())));
  const { useShellStore } = await import("../../src/renderer/src/app/store");

  await showRecord();
  readsWhole("[data-record-chrome]");

  useShellStore.getState().openCrewmateView(TASK_ID);
  await expect.element(page.getByRole("textbox", { name: CREWMATE_WORDS.field })).toBeVisible();
  await stageAtRest();
  readsWhole("[data-task-crewmate] [data-record-chrome]");

  // Source: the design skill's task record (components/cards/TaskRecord.prompt.md): its top row
  // is the status pill, the reason beside it and the task key, which the window keeps.
  await page.viewport(SMALLEST_WINDOW.width, SMALLEST_WINDOW.height);
  await showRecord();
  readsWhole("[data-record-chrome]");
  const { pill, reason, key } = headParts("[data-record-chrome]");
  const pillBox = pill.getBoundingClientRect();
  for (const [name, part] of Object.entries({ reason, key })) {
    const box = part.getBoundingClientRect();
    expect(box.x, `the ${name} sits after the pill`).toBeGreaterThan(pillBox.right);
    expect(
      Math.abs(middle(box) - middle(pillBox)),
      `the ${name} is on the pill's row`,
    ).toBeLessThanOrEqual(0.5);
  }
});
