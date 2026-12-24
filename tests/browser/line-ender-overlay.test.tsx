import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { box, boxLocator, openOverlay, TITLES } from "./overlayMessage";
import { stageAtRest } from "./stack";

/**
 * Line enders in the card layer's message box (docs/composer.md, "Line
 * enders"): the captain's words auto submit there as in the window.
 */

test("the card layer's message box sends a line ender's sentence with the shown card", async () => {
  const bridge = await openOverlay(TITLES, null);
  await stageAtRest();
  await expect.poll(() => box()).not.toBeNull();

  await userEvent.click(boxLocator());
  await userEvent.keyboard("merge it, briefly");
  expect(box()?.hasAttribute("data-line-ender")).toBe(true);
  await expect
    .poll(() => bridge.requests("inf:converse").map(([turn]) => turn), { timeout: 5000 })
    .toEqual([expect.objectContaining({ text: "merge it.", visibleCardId: "stays-1" })]);
  await expect.poll(() => box()?.value).toBe("");
});
