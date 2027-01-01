import type { ConversationRound } from "@shared/conversation";
import type { LastTurn } from "@shared/lastTurn";
import type { Appearance, ShellPreferences } from "@shared/preferences";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import { inShown, SHOWN_ENTRY, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Intent: a reported bug, that a message sent from the home view with Enter took the message box away. A sent message
 * opens the conversation, which opens maximized where Default card size says so, and the message box is the
 * conversation's own field (docs/composer.md, "The conversation"). Failure: the box is hidden or covered there, a
 * second message cannot be typed, sending it gives the conversation its usual size back, or Tab never leaves the
 * conversation for the box.
 */

const EARLIER = Date.UTC(2026, 10, 3, 9);

const maximized = () => document.querySelector("[data-card-layer][data-card-maximized]") !== null;
const boxSeen = () => messageBox()?.checkVisibility({ visibilityProperty: true }) ?? false;
const box = (selector: string) => {
  const part = document.querySelector(selector);
  if (!part) throw new Error(`The window drew no ${selector}`);
  return part.getBoundingClientRect();
};
/** What the person sent, as the conversation on the stage shows it. */
const sentWords = () =>
  [...document.querySelectorAll(`${SHOWN_ENTRY} [data-conversation-you]`)].map((you) =>
    you.textContent?.trim(),
  );

test("the message box stays under a maximized conversation and sends the next message from there", async () => {
  const home = subscribed(freshHome());
  const bridge = fakeBridge(home);
  const read = home["inf:settings:appearance:get"] as Appearance;
  const appearance: Appearance = { ...read, defaultCardSize: "maximized" };
  bridge.answer("inf:settings:appearance:get", () => appearance);
  const prefs = home["inf:shell:preferences"] as ShellPreferences;
  bridge.answer("inf:shell:preferences", () => ({ ...prefs, appearance }));

  // The core keeps each message as the newest round and tells the window; the first mate has not answered it yet.
  let rounds: ConversationRound[] = Array.from({ length: 12 }, (_, i) => ({
    id: `earlier-${12 - i}`,
    at: EARLIER + (12 - i) * 60_000,
    kind: "message",
    you: `How far along is part ${12 - i} of the release?`,
    reply: {
      text: `Part ${12 - i} is built and its checks pass. It waits for the part after it.`,
      eligibility: "completed",
    },
  }));
  const lastTurn = (): LastTurn | null => {
    const newest = rounds[0];
    return newest?.kind === "message"
      ? {
          askId: newest.id,
          sentAt: newest.at,
          you: newest.you,
          reply: newest.reply,
          previous: null,
        }
      : null;
  };
  bridge.answer("inf:conversation:thread", () => ({ rounds, more: false }));
  bridge.answer("inf:conversation:last-turn", lastTurn);
  bridge.answer("inf:converse", (turn) => {
    const you = typeof turn === "string" ? turn : (turn.text ?? "");
    const at = EARLIER + (rounds.length + 1) * 60_000;
    const askId = `sent-${rounds.length}`;
    rounds = [{ id: askId, at, kind: "message", you, reply: null }, ...rounds];
    bridge.push("inf:event", { type: "user_turn", text: you, askId, sentAt: at });
    return { ok: true };
  });
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);

  // Section: a message sent from the home view brings the conversation up maximized, the box under it with the keyboard.
  const first = "Show me where the release stands";
  await userEvent.fill(messageBoxLocator(), first);
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => sentWords().at(-1)).toBe(first);
  await stageAtRest();
  expect(maximized()).toBe(true);
  expect(boxSeen(), "the message box is drawn under the conversation").toBe(true);
  await expect.poll(() => document.activeElement === messageBox()).toBe(true);
  expect(box("[data-prompt-dock]").top).toBeGreaterThanOrEqual(
    box("[data-card-pager-lane]").bottom,
  );
  expect(box("[data-prompt-dock]").bottom).toBeLessThanOrEqual(window.innerHeight);

  // Section: more lines in the box take their room from the conversation, never cover it.
  const before = inShown("[data-conversation]").closest("[data-stage-entry]");
  const height = before?.getBoundingClientRect().height ?? 0;
  const next = ["And then", "tell me", "what is left"];
  await userEvent.keyboard(next.join("{Shift>}{Enter}{/Shift}"));
  await expect.poll(() => messageBox()?.value).toBe(next.join("\n"));
  await expect.poll(() => before?.getBoundingClientRect().height).toBeLessThan(height);
  await expect
    .poll(() => box("[data-prompt-dock]").top - box("[data-card-pager-lane]").bottom)
    .toBeGreaterThanOrEqual(0);

  // Section: it sends from there, and the conversation stays maximized with the box under it.
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => bridge.requests("inf:converse").length).toBe(2);
  await expect.poll(() => sentWords().at(-1)).toBe(next.join("\n"));
  await stageAtRest();
  expect(maximized()).toBe(true);
  expect(boxSeen()).toBe(true);

  // Section: Tab leaves the conversation at its end, where a maximized card's round would hold it.
  const last = [...document.querySelectorAll<HTMLElement>("[data-card-pager-lane] button")].at(-1);
  if (!last) throw new Error("The conversation's lane drew no button");
  last.focus();
  await userEvent.tab();
  expect(document.activeElement?.closest("[data-card-layer]")).toBeNull();
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
