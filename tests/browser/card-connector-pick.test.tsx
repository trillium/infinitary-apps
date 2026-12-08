import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, cardLeave, inShown, SHOWN_ENTRY, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * INA-115's approved plan, part 1 (docs/connector.md, "Grants"): a connected
 * service's press its grants do not cover is refused, and "the service's pick
 * shows as a tag on that button, never picked" - so the card names the
 * service and the button on its footer line and on that button's rest label,
 * and only the captain's own click presses it.
 */

const SERVICE = "chat-bridge";
const PICKED = {
  id: "connector-picked",
  title: "Stop the nightly crawl?",
  keep: "Keep it running",
  stop: "Stop it",
};
const OTHER = {
  id: "connector-other",
  title: "Stop the weekly report?",
  keep: "Keep sending it",
  stop: "Stop sending it",
};

async function shownCard(title: string): Promise<void> {
  await expect.element(page.getByRole("region", { name: title, exact: true })).toBeVisible();
  await stageAtRest();
}

const button = (name: string) =>
  page.getByRole("region", { name: PICKED.title, exact: true }).getByRole("button", {
    name,
    exact: true,
  });

test("a card a connected service picked on names the service and the button it picked; another card names none", async () => {
  const home = subscribed(await seededHome({ service: SERVICE, picked: PICKED, other: OTHER }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  await openSize();
  await openWindow(bridge);
  const words = m.shellCardConnectorPick({ service: SERVICE, label: PICKED.stop });

  await shownCard(PICKED.title);
  expect(inShown("[data-card-connector-pick]").textContent).toBe(words);
  await expect.element(button(PICKED.stop)).toHaveAccessibleDescription(words);
  await expect.element(button(PICKED.keep)).not.toHaveAccessibleDescription(words);
  // Nothing was pressed for the captain: the picked button waits, unpressed.
  expect(bridge.requests("inf:cards:act")).toEqual([]);
  await userEvent.click(cardLeave());

  await shownCard(OTHER.title);
  expect(document.querySelector(`${SHOWN_ENTRY} [data-card-connector-pick]`)).toBeNull();
});
