import { RECORD_NEXT_LABELS } from "@shared/recordBar";
import { CLOSE_DONE_LABEL } from "@shared/recordCloseDone";
import { DROP_TASK_LABEL } from "@shared/recordDrop";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { RECORD_BAR_TASK as TASK_ID } from "../fixtures/recordBarPhone";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { intersects, within } from "./layout";
import { inShown, SHOWN_ENTRY, shownEntry, stageAtRest } from "./stack";
import { openWindow } from "./window";

// Source: FORK-239's goal. In the web view at 402 px the record of a task waiting on a decision
// drew Drop task, Close as done and Show the card on one line wider than the card, so Show the
// card was cut at the card's right edge.
test("at a phone's width a task record's action bar keeps Drop task, Close as done and Show the card whole inside the card", async () => {
  await page.viewport(402, 874);
  await openWindow(fakeBridge(subscribed(await seededHome())));
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  const { HOLD_LIMIT_MS } = await import("../../src/renderer/src/app/stage/CardLayer");

  useShellStore.getState().openRecord(TASK_ID);
  // This page serves no record body frame, so the record shows at the stage's hold limit.
  await expect
    .poll(() => document.querySelector(`${SHOWN_ENTRY} [data-record-footer]`), {
      timeout: 2 * HOLD_LIMIT_MS,
    })
    .not.toBeNull();
  await stageAtRest();

  const card = shownEntry()?.getBoundingClientRect();
  if (!card) throw new Error("The stage shows no card");
  const row = (
    inShown("[data-record-footer]").firstElementChild as HTMLElement
  ).getBoundingClientRect();
  const buttons = [...inShown("[data-record-footer]").querySelectorAll("button")].map((button) => ({
    name: button.innerText.trim(),
    box: button.getBoundingClientRect(),
  }));
  expect(buttons.map((button) => button.name)).toEqual([
    DROP_TASK_LABEL,
    CLOSE_DONE_LABEL,
    RECORD_NEXT_LABELS["show-card"],
  ]);
  for (const button of buttons) {
    expect(within(button.box, card), `${button.name} lies inside the card`).toEqual([]);
    expect(within(button.box, row), `${button.name} lies inside the bar's row`).toEqual([]);
    for (const other of buttons)
      if (other !== button)
        expect(intersects(button.box, other.box), `${button.name} is clear of ${other.name}`).toBe(
          false,
        );
  }
  // The captain's layout B (FI3-948): Drop task holds the bar's left edge, the next step its right.
  const [drop, , show] = buttons;
  expect(drop?.box.left).toBeCloseTo(row.left, 0);
  expect(show?.box.right).toBeCloseTo(row.right, 0);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);
});
