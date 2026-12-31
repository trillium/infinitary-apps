import { expect, type Page } from "@playwright/test";
import type { ScriptedCall } from "../helpers/scriptedCalls";
import { leaveConversation } from "./lastTurn";
import { shownCard, stageAtRest } from "./stack";

/**
 * Clears the conversation a scripted ask brought up over the stage's card,
 * once its turn made `calls` (docs/composer.md, "The conversation"). A turn
 * that shows a card brings that card in front of the conversation as it ends,
 * so there is none in view to close: the card is waited for instead. Any
 * other turn leaves the conversation up, and expanding Tasks while it stands
 * folds the side panels away: a row press racing the fold loses its focus or
 * its Enter. For an ask sent with a card already on the stage: on an empty
 * one, a card arriving closes the conversation itself.
 */
export async function leaveAsk(page: Page, calls: readonly ScriptedCall[]): Promise<void> {
  const asked = calls.find((call) => call.name === "emit_card");
  if (!asked) return leaveConversation(page);
  const { title } = asked.args;
  if (!title) throw new Error("leaveAsk finds the card an ask shows by its title");
  await expect(shownCard(page, title)).toBeVisible({ timeout: 30_000 });
  await stageAtRest(page);
}
