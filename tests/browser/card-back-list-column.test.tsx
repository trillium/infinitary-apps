import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { goBackToCard } from "../../src/renderer/src/app/cardBack";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { answerStack, stageAtRest } from "./stack";
import { openWindow } from "./window";

// The captain asked for a way back to the card they just interacted with, one they opened included
// (docs/keyboard.md, "Going back to a card"). In the list's column beside a card, opening a row only
// moves the keyboard to the card already showing there, as stepping to that column does, so the
// press itself must tell the window the card was used.

const TITLES = ["Merge the login fix", "Turn on nightly backups", "Rename the release branch"];
const region = (title: string) => page.getByRole("region", { name: title, exact: true });
const row = (title: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-view-column="list"] [role="option"]')].find(
    (each) => each.textContent?.includes(title),
  );

test("a card opened from its row in the list's column is the one gone back to", async () => {
  // Wide enough for the list to stand in its own column beside the card.
  await page.viewport(1920, 1040);
  const home = await seededHome({ titles: TITLES });
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  await openWindow(bridge);
  const [first = "", second = "", third = ""] = TITLES;
  await expect.element(region(first)).toBeVisible();
  await expect.poll(() => row(second)).toBeTruthy();

  await userEvent.click(row(second) as HTMLElement);
  await expect.element(region(second)).toBeVisible();
  await stageAtRest();
  await userEvent.click(page.getByRole("button", { name: "Next card", exact: true }));
  await expect.element(region(third)).toBeVisible();
  await stageAtRest();

  await goBackToCard(useShellStore);
  await expect.element(region(second)).toBeVisible();
});
