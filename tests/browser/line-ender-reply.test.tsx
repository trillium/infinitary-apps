import type { CardMessage, CardThread } from "@shared/cards";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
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

  refuse = true;
  await userEvent.click(box());
  await userEvent.keyboard("and drop the other one lap");
  await expect.poll(() => sent().length, { timeout: 5000 }).toBe(2);
  await expect.poll(() => box().value).toBe("and drop the other one");
  expect(box().hasAttribute("data-line-ender")).toBe(false);
});
