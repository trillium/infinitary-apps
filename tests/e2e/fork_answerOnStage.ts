import { expect, type Page } from "@playwright/test";
import { MOCK_ANSWER_TITLE } from "./mockProvider";
import { shownCard } from "./stack";

/**
 * The core lists the answer card before the window hears of it: card pushes are merged over a short
 * timer (`CardBroadcast`). Its arrival in the window is what closes the conversation the message
 * opened, so a card closed inside that gap leaves the conversation on the stage.
 */
export async function answerOnStage(page: Page): Promise<void> {
  await expect(shownCard(page, MOCK_ANSWER_TITLE)).toBeVisible({ timeout: 30_000 });
}
