import { expect, test } from "@playwright/test";
import { leaveSettings } from "./handoverCards";
import {
  askFirstmate,
  bubbleWords,
  conversation,
  conversationReplies,
  conversationReplyTile,
  conversationYou,
  leaveConversation,
  mateBubble,
  yourBubble,
} from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { ANSWER_PROMPT_MARKER, MOCK_ANSWER_TITLE, MOCK_FM_DONE_TEXT } from "./mockProvider";
import { promptInput } from "./prompt";
import {
  BACKLOG_ASK,
  BACKLOG_CARD_TITLE,
  conversationRounds,
  REMINDER_ASK,
  REMINDER_REPLY,
} from "./scenarios/conversationRounds";
import { shownCard, stageAtRest } from "./stack";

/**
 * Intent: the captain's ask, "the default interaction when I talk to you in
 * the UI is to be that we bring up the conversation view with you because
 * this small box doesn't do it for me unless you are yourself gonna route me
 * to another card or something" (docs/composer.md, "The conversation"), and
 * the captain's standing rule that the fork puts a feature asked for behind a
 * setting that is on by default. Fixture: the conversation scenario's
 * reminder (a reply in words) and backlog question (a note), and the mock
 * first mate's answer card, sent from the main message box of the real
 * window. Failure: a message leaves only the strip above the box, the box
 * loses the keyboard, a card arriving on the empty stage or the answer card
 * stays behind the conversation, Esc loses the card the conversation covered,
 * or a message sent with Appearance's switch off opens the conversation.
 */

let launched: LaunchedApp;

test.afterEach(async () => {
  await launched?.close();
});

test("a message brings the conversation up, a card its answer shows comes in front, and Esc steps back", async () => {
  launched = await launchApp({ withMockProvider: true, scenarios: [conversationRounds] });
  const { page } = launched;
  const input = promptInput(page);
  await expect(input).toBeEnabled({ timeout: 30_000 });

  await test.step("from the empty stage, the conversation holds the message and its reply, the box keeping the keyboard", async () => {
    await askFirstmate(page, REMINDER_ASK);
    await expect(conversation(page)).toBeVisible();
    await expect(page.locator("[data-last-turn]")).toHaveCount(0);
    await expect(conversationYou(page)).toHaveText([REMINDER_ASK]);
    await expect(conversationReplies(page)).toHaveText([REMINDER_REPLY]);
    await expect(input).toBeFocused();
    await leaveConversation(page);
    await expect(bubbleWords(yourBubble(page))).toHaveText(REMINDER_ASK);
  });

  await test.step("from the empty stage, a card the answer shows takes the stage and the conversation closes, the box keeping the keyboard", async () => {
    await askFirstmate(page, BACKLOG_ASK);
    await expect(shownCard(page, BACKLOG_CARD_TITLE)).toBeVisible();
    await expect(conversation(page)).toHaveCount(0);
    await expect(input).toBeFocused();
  });

  const asked = "How is the alpha coming along?";
  await test.step("over a card, the conversation covers it with the message and reply, and Esc gives the card back", async () => {
    await askFirstmate(page, asked);
    await expect(conversation(page)).toBeVisible();
    await expect(conversationYou(page).last()).toHaveText(asked);
    await expect(conversationReplies(page).last()).toHaveText(MOCK_FM_DONE_TEXT);
    await expect(input).toBeFocused();
    await leaveConversation(page);
    await expect(shownCard(page, BACKLOG_CARD_TITLE)).toBeVisible();
  });

  const answerAsk = `Please ${ANSWER_PROMPT_MARKER}`;
  await test.step("over a card, the answer card comes in front of the conversation as the turn ends, and its Esc returns there", async () => {
    await askFirstmate(page, answerAsk);
    await expect(shownCard(page, MOCK_ANSWER_TITLE)).toBeVisible();
    await expect(conversation(page)).toHaveCount(0);
    await expect(input).toBeFocused();
    // The card takes the keyboard as the captain presses it; its Esc goes back.
    await stageAtRest(page);
    await shownCard(page, MOCK_ANSWER_TITLE).click({ position: { x: 4, y: 4 } });
    await page.keyboard.press("Escape");
    await expect(conversation(page)).toBeVisible();
    await expect(conversationYou(page).last()).toHaveText(answerAsk);
    await expect(conversationReplyTile(page).last()).toHaveText(new RegExp(MOCK_ANSWER_TITLE));
    // Closing the conversation leaves the answer on the stage.
    await leaveConversation(page);
    await expect(shownCard(page, MOCK_ANSWER_TITLE)).toBeVisible();
  });

  const thanks = "Thanks, that is all for now.";
  await test.step("turned off in Appearance, a message leaves the conversation closed and its reply shows above the box", async () => {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Appearance", exact: true }).click();
    const opens = page.locator('[data-setting="send-opens-conversation"]').getByRole("switch");
    await expect(opens).toHaveAttribute("aria-checked", "true");
    await opens.click();
    await expect(opens).toHaveAttribute("aria-checked", "false");
    await leaveSettings(page);
    await askFirstmate(page, thanks);
    await expect(bubbleWords(mateBubble(page))).toHaveText(MOCK_FM_DONE_TEXT);
    await expect(bubbleWords(yourBubble(page))).toHaveText(thanks);
    await expect(conversation(page)).toHaveCount(0);
    await expect(shownCard(page, MOCK_ANSWER_TITLE)).toBeVisible();
  });
});
