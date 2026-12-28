import { expect, test } from "@playwright/test";
import { askFirstmate, conversation, conversationReplies } from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { heroShot, regionShot } from "./pictures";
import { promptInput } from "./prompt";
import {
  FIRST_CHART_TITLE,
  ONE_CARD_ASK,
  ONE_CARD_REPLY,
  ONE_CARD_TITLE,
  replyCardTiles,
  SECOND_CHART_TITLE,
  TWO_CARDS_ASK,
  TWO_CARDS_REPLY,
} from "./scenarios/replyCardTiles";
import { noteDone, shownCard, stageAtRest } from "./stack";
import { pressKey, runFromSearch } from "./windowKeys";

/**
 * FORK-17's first piece, from the captain's words: "whenever infinitary is
 * referencing a card it actually contains a link to that card". A reply that
 * showed, revised, closed or answered cards keeps those cards as its saved
 * delivery facts (`captain_asks.delivery_facts`), and the Conversation draws
 * a tile under that reply for each one, which opens the card
 * (docs/composer.md, "The conversation").
 *
 * Driven through the real first mate session and the mock provider: the
 * first turn shows one card and the second shows two, so each reply's row is
 * read against its own turn and the two never share a tile.
 */
let launched: LaunchedApp;

test.afterEach(async () => {
  await launched?.close();
});

/** The tiles drawn under each message round's reply, oldest first. */
const replyCards = (page: Parameters<typeof conversation>[0]) =>
  conversation(page).locator("[data-conversation-reply-cards]");

/** The message round's own element in the Conversation, by the reply it carries. */
const messageRound = (page: Parameters<typeof conversation>[0], reply: string) =>
  conversation(page)
    .locator('[data-conversation-round][data-kind="message"]')
    .filter({ hasText: reply });

/**
 * Ends a note with its own Got it, the one button a note carries, so the
 * card leaves the stack: a put-aside card comes back to the stage once the
 * one above it goes, and the Conversation opens at the foot with no card up.
 */
async function endNote(page: Parameters<typeof conversation>[0], title: string): Promise<void> {
  await expect(shownCard(page, title)).toBeVisible({ timeout: 30_000 });
  await stageAtRest(page);
  await noteDone(page).click();
  await expect(shownCard(page, title)).toHaveCount(0);
}

test("the conversation draws a tile under a reply for each card it acted on, and a tile opens it", async () => {
  launched = await launchApp({ withMockProvider: true, scenarios: [replyCardTiles] });
  const { page } = launched;
  await resizeWindow(launched.app, page, { width: 1280, height: 800 });
  await expect(promptInput(page)).toBeEnabled({ timeout: 30_000 });

  await askFirstmate(page, ONE_CARD_ASK);
  await endNote(page, ONE_CARD_TITLE);
  await askFirstmate(page, TWO_CARDS_ASK);
  await endNote(page, FIRST_CHART_TITLE);
  await endNote(page, SECOND_CHART_TITLE);

  await runFromSearch(launched.app, page, "firstmate.reply");
  await expect(conversation(page)).toBeVisible();
  await expect(conversationReplies(page)).toHaveText([ONE_CARD_REPLY, TWO_CARDS_REPLY]);

  const shot = process.env.FM_REPLY_TILES_SHOT;
  if (shot) {
    await regionShot(
      messageRound(page, TWO_CARDS_REPLY),
      test.info().outputPath(`conversation-reply-cards-${shot}.png`),
    );
  }
  if (process.env.FM_REPLY_TILES_HERO === "1") {
    await heroShot(launched.app, page, {
      region: messageRound(page, TWO_CARDS_REPLY),
      anchors: [promptInput(page)],
      name: "conversation-reply-cards",
    });
  }

  // Each message's reply keeps the cards its own turn acted on, in the order
  // the first mate acted on them, and never another turn's.
  await expect(replyCards(page)).toHaveCount(2);
  await expect(replyCards(page).nth(0).locator("[data-conversation-card]")).toHaveText([
    new RegExp(ONE_CARD_TITLE),
  ]);
  await expect(replyCards(page).nth(1).locator("[data-conversation-card]")).toHaveText([
    new RegExp(FIRST_CHART_TITLE),
    new RegExp(SECOND_CHART_TITLE),
  ]);

  // A tile is the card's door, and a key opens it as a press does
  // (docs/keyboard.md, "A new feature"): Enter brings the card forward, and
  // the way back returns to the Conversation where the captain left it.
  await pressKey(replyCards(page).nth(1).locator("[data-conversation-card]").nth(1), "Enter");
  await expect(shownCard(page, SECOND_CHART_TITLE)).toBeVisible({ timeout: 30_000 });
  await expect(conversation(page)).toHaveCount(0);
  await stageAtRest(page);
  await page.keyboard.press("Escape");
  await expect(conversation(page)).toBeVisible();
});
