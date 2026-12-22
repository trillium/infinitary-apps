import { expect, test } from "@playwright/test";
import {
  askFirstmate,
  conversation,
  conversationReplies,
  leaveConversation,
  mateBubble,
} from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { heroShot, regionShot } from "./pictures";
import { promptInput } from "./prompt";
import { CARD_ID_ASK, cardIdReply, cardIdTarget, NOT_A_CARD } from "./scenarios/cardIdReply";
import {
  BACKLOG_ASK,
  BACKLOG_CARD_TITLE,
  conversationRounds,
} from "./scenarios/conversationRounds";
import { cardSurface, noteDone, shownCard } from "./stack";
import { pressKey } from "./windowKeys";

/**
 * A card id in the conversation is a link (docs/composer.md "The conversation",
 * the captain's ask: "when you reference a card in the chat, I want that card
 * to turn into a link"): the first mate's words name an ended card by its id
 * and a phrase that names no card; only the card's id is a link, with the
 * card's title on rest, and Enter on it opens the card as a past card.
 */
let launched: LaunchedApp;

test.afterEach(async () => {
  await launched?.close();
});

test("a card id the computer keeps is a link in the conversation and opens its card by key", async () => {
  launched = await launchApp({
    withMockProvider: true,
    scenarios: [conversationRounds, cardIdReply],
  });
  const { page } = launched;
  await resizeWindow(launched.app, page, { width: 1280, height: 800 });
  await expect(promptInput(page)).toBeEnabled({ timeout: 30_000 });
  await askFirstmate(page, BACKLOG_ASK);
  await expect(shownCard(page, BACKLOG_CARD_TITLE)).toBeVisible({ timeout: 30_000 });
  cardIdTarget.id = await page.evaluate(async (title) => {
    const cards = await window.infinitary.cards.list();
    return cards.find((card) => card.title === title)?.id ?? "";
  }, BACKLOG_CARD_TITLE);
  expect(cardIdTarget.id).toMatch(/^card-/);
  await noteDone(page).click();
  await expect(shownCard(page, BACKLOG_CARD_TITLE)).toHaveCount(0);
  await askFirstmate(page, CARD_ID_ASK);
  // A main-box send opens the Conversation, which hides the strip the bubble sits on.
  await leaveConversation(page);
  await mateBubble(page).click();
  const reply = conversationReplies(page).last();
  await expect(conversation(page)).toBeVisible();
  const link = reply.locator(`[data-card-link="${cardIdTarget.id}"]`);
  await expect(link).toHaveText(cardIdTarget.id);
  await expect(link).toHaveAttribute("title", BACKLOG_CARD_TITLE);
  await expect(reply.locator("[data-card-link]")).toHaveCount(1);
  await expect(reply).toContainText(NOT_A_CARD);
  await regionShot(cardSurface(page), test.info().outputPath("conversation-card-id-link.png"));
  if (process.env.CARD_ID_HERO === "1") {
    await heroShot(launched.app, page, {
      region: cardSurface(page),
      anchors: [promptInput(page)],
      name: "card-ids-as-links",
    });
  }
  await pressKey(link, "Enter");
  await expect(page.locator(`[data-past-card="${cardIdTarget.id}"]`)).toBeVisible();
});
