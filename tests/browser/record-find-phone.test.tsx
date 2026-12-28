import { CREWMATE_WORDS } from "@shared/crewTranscript";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { CREWMATE_FILES_TASK as TASK_ID } from "../fixtures/crewmateTabFiles";
import { fakeBridge } from "./bridge";
import { buttonsOutside, expectFindHasRoom, typeInFind } from "./findRoom";
import { seededHome, subscribed } from "./freshHome";
import { inShown, SHOWN_ENTRY, stageAtRest } from "./stack";
import { openWindow } from "./window";

/** A word of the seeded task's title, which its record and its Crewmate tab both show. */
const WORDS = "toggle";

/**
 * Opens Find in this card on the shown record's head from its ⋯ menu, types
 * the words and checks they have room, and that the field keeps clear of
 * every button the head keeps beside it: Fast path, the pin, the ⋯ menu, Maximize and Hide.
 */
async function findHasRoom(head: string, corner: (string | null)[]): Promise<void> {
  await typeInFind(WORDS);
  const chrome = inShown(head);
  const beside = buttonsOutside(chrome, inShown("[data-card-find]"));
  expect(
    beside.map((button) => button.name),
    "the head keeps its corner buttons",
  ).toEqual(corner);
  expectFindHasRoom(beside, chrome, "in the head");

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
  const fastPath = inShown("[data-record-fast-path]").getAttribute("aria-label");
  await findHasRoom("[data-record-chrome]", [fastPath, pin, "Card menu", "Maximize card", "Hide"]);

  useShellStore.getState().openCrewmateView(TASK_ID);
  await expect.element(page.getByRole("textbox", { name: CREWMATE_WORDS.field })).toBeVisible();
  await stageAtRest();
  await findHasRoom("[data-task-crewmate] [data-record-chrome]", [
    "Card menu",
    "Maximize card",
    "Hide",
  ]);
});
