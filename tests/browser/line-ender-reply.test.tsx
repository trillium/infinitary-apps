import type { CardMessage, CardThread } from "@shared/cards";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { pasteText } from "./prompt";
import { inShown } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Line enders in a card's reply box (docs/composer.md, "Line enders"): the
 * captain's words auto submit a reply.
 */

const CARD_ID = "thread-card";
const TITLE = "Two ways to fix the flaky test";

test("a card's reply ending in a line ender sends without the word, and a refused reply keeps its text", async () => {
  const bridge = fakeBridge(subscribed(await seededHome({ cardId: CARD_ID, title: TITLE })));
  const messages: CardMessage[] = [];
  const thread = (): CardThread => ({ cardId: CARD_ID, messages: [...messages] });
  let refuse = false;
  bridge.answer("inf:cards:reply", (_cardId, reply) => {
    if (refuse) throw new Error("The card took no reply.");
    const text = typeof reply === "string" ? reply : (reply.text ?? "");
    messages.push({ id: messages.length + 1, cardId: CARD_ID, who: "captain", text, at: 1 });
    return thread();
  });
  bridge.answer("inf:cards:seen-update", { ok: true });
  await openSize();
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  const box = () => inShown("[data-card-reply] textarea") as HTMLTextAreaElement;
  const sent = () =>
    bridge
      .requests("inf:cards:reply")
      .map(([, reply]) => (typeof reply === "string" ? reply : reply.text));

  await userEvent.click(box());
  await userEvent.keyboard("keep the retry gravely");
  expect(box().hasAttribute("data-line-ender")).toBe(true);
  await expect.poll(sent, { timeout: 5000 }).toEqual(["keep the retry"]);
  await expect.poll(() => box().value).toBe("");

  const waiting = () => box().hasAttribute("data-line-ender");
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  const { focusedDictationField } = await import("../../src/renderer/src/voice/dictationFields");
  const clear = async () => {
    useShellStore.getState().setReplyDraft(CARD_ID, "");
    await expect.poll(() => box().value).toBe("");
  };

  // Section: Escape and more typing each end the wait.
  await userEvent.click(box());
  await userEvent.keyboard("hold that lap");
  expect(waiting()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(waiting()).toBe(false);
  await userEvent.keyboard(" and this bravely");
  expect(waiting()).toBe(true);
  await userEvent.keyboard(" too");
  expect(waiting()).toBe(false);
  await clear();

  // Section: a restored draft starts nothing.
  useShellStore.getState().setReplyDraft(CARD_ID, "restored bravely");
  await expect.poll(() => box().value).toBe("restored bravely");
  expect(waiting()).toBe(false);
  await clear();

  // Section: words from the built-in dictation start the wait.
  await userEvent.click(box());
  focusedDictationField()?.insert("spoken aloud bravely");
  expect(box().value).toBe("spoken aloud bravely ");
  await expect.poll(waiting).toBe(true);
  await clear();

  // Section: a paste long enough to become a chip loses the word and sends.
  const log = `${"a line of the log ".repeat(140)}end`;
  pasteText(box(), `${log} bravely`);
  await expect.poll(() => sent().length, { timeout: 5000 }).toBe(2);
  const chip = JSON.stringify(bridge.requests("inf:cards:reply")[1]);
  expect(chip).toContain(log);
  expect(chip).not.toContain("bravely");

  // Section: a refused chip sends nothing.
  for (let held = 0; held < 4; held++)
    useShellStore.getState().attachReplyPaste(CARD_ID, `${log} ${held}`);
  pasteText(box(), `${log} bravely`);
  expect(waiting()).toBe(false);
  expect(useShellStore.getState().replyPastes[CARD_ID]).toHaveLength(4);
  useShellStore.setState({ replyPastes: {}, replyNotices: {} });

  refuse = true;
  await userEvent.click(box());
  await userEvent.keyboard("and drop the other one lap");
  await expect.poll(() => sent().length, { timeout: 5000 }).toBe(3);
  await expect.poll(() => box().value).toBe("and drop the other one");
  expect(box().hasAttribute("data-line-ender")).toBe(false);
});
