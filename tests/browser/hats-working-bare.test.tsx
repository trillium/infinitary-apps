import type { ConversationRound } from "@shared/conversation";
import { expect, test } from "vitest";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { hatWordsOver } from "./hatWords";
import { SHOWN_ENTRY, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Intent: the captain's ask to take the hat off the word Working: "we don't
 * need a hat over the word working" (docs/hats.md, "Where hats are left
 * out"). The first mate's Working line wears no hat above the message box
 * or in the conversation; the call's chip is
 * tests/browser/hats-bare-words.test.tsx's. Fixture: the captain's message
 * while the first mate works on it. Failure: a hat over Working, or none
 * over the captain's own message beside it.
 */

const MESSAGE = "Check whether the nightly export ran";

test("the first mate's Working line wears no hat, in the last turn and in the conversation, while the captain's message keeps its hats", async () => {
  const at = Date.now();
  const round: ConversationRound = { id: "r1", at, kind: "message", you: MESSAGE, reply: null };
  const bridge = fakeBridge(subscribed(freshHome()));
  bridge.answer("inf:conversation:thread", async () => ({ rounds: [round], more: false }));
  await openSize();
  await openWindow(bridge);

  // Section: the last turn above the message box, as the first mate starts on the message.
  const working = () =>
    document.querySelector('[data-last-turn-bubble="firstmate"][data-state="working"]');
  const yours = () => document.querySelector('[data-last-turn-bubble="you"]');
  // The core's events reach the window only once it has started, which the message read into its strip shows.
  await expect.poll(() => yours()?.textContent).toBe(MESSAGE);
  bridge.push("inf:event", { type: "user_turn", text: MESSAGE, sentAt: at });
  bridge.push("inf:event", { type: "firstmate_state", busy: true });
  await expect.poll(() => working()?.textContent).toBe(m.shellLastTurnWorking());
  await expect
    .poll(() => hatWordsOver(yours()))
    .toEqual(expect.arrayContaining(["Check", "nightly", "export"]));
  expect(hatWordsOver(working())).toEqual([]);

  // Section: the conversation, open on the same message.
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.getState().showSentMessage(at, false);
  const conversation = () => document.querySelector(`${SHOWN_ENTRY} [data-conversation]`);
  const conversationWorking = () =>
    conversation()?.querySelector('[data-conversation-words][data-state="working"]') ?? null;
  await expect.poll(() => conversationWorking()?.textContent).toBe(m.shellLastTurnWorking());
  await stageAtRest();
  await expect
    .poll(() => hatWordsOver(conversation()?.querySelector("[data-conversation-you]") ?? null))
    .toEqual(expect.arrayContaining(["Check", "nightly", "export"]));
  expect(hatWordsOver(conversationWorking())).toEqual([]);
});
