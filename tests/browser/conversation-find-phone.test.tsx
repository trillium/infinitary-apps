import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { buttonsOutside, expectFindHasRoom, typeInFind } from "./findRoom";
import { freshHome, subscribed } from "./freshHome";
import { inShown, SHOWN_ENTRY, stageAtRest } from "./stack";
import { openWindow } from "./window";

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

  await typeInFind("the page");

  const head = inShown("[data-card-head]");
  const corner = buttonsOutside(head, inShown("[data-card-head-line]"));
  expect(
    corner.map((button) => button.name),
    "the corner keeps the ⋯ menu, Maximize and Hide",
  ).toEqual(["Card menu", "Maximize card", "Hide"]);
  expectFindHasRoom(corner, head, "in the head");
});
