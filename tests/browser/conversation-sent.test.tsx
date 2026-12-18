import type { ConversationRound } from "@shared/conversation";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { SHOWN_ENTRY, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * A message sent brings the conversation up (the captain's words: "the
 * default interaction when I talk to you in the UI is to be that we bring up
 * the conversation view with you"; docs/composer.md, "The conversation"):
 * its reply coming in leaves the reader where they scrolled meanwhile, and a
 * message sent while the conversation shows its Cards view, which lists no
 * message, switches it to Everything.
 */

const START = Date.UTC(2026, 10, 3, 9);

const message = (n: number, reply: string | null): ConversationRound => ({
  id: `r${n}`,
  at: START + n * 60_000,
  kind: "message",
  you: `What did the tide gauge read at mark ${n}?`,
  reply: reply === null ? null : { text: reply, eligibility: "completed" },
});

const replyOf = (n: number) =>
  Array.from(
    { length: 2 + (n % 4) },
    (_, i) => `Mark ${n} read ${(1.8 + ((n + i) % 5) * 0.4).toFixed(1)} m on the falling tide.`,
  ).join(" ");

const frames = () =>
  new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(undefined))));

test("a sent message's reply leaves the reader's place, and a message sent from Cards shows Everything", async () => {
  // Newest first, as the core pages them: thirty answered messages, under each one `send` adds.
  let rounds: ConversationRound[] = Array.from({ length: 30 }, (_, i) =>
    message(30 - i, replyOf(30 - i)),
  );
  let reads = 0;
  const bridge = fakeBridge(subscribed(freshHome()));
  bridge.answer("inf:conversation:thread", async () => {
    reads += 1;
    return { rounds, more: false };
  });
  await openSize();
  await openWindow(bridge);
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  const shell = () => useShellStore.getState();
  /** As the window sends one: the core saves it as the newest round, its receipt comes and the first mate starts. */
  const send = (round: ConversationRound) => {
    rounds = [round, ...rounds];
    useShellStore.setState((s) => ({ lastTurnSeq: s.lastTurnSeq + 1, firstmateBusy: true }));
    shell().showSentMessage(round.at, false);
  };

  // The conversation comes up at the foot of the message just sent.
  const sent = message(31, null);
  send(sent);
  const conversation = () =>
    document.querySelector<HTMLElement>(`${SHOWN_ENTRY} [data-conversation]`);
  await expect.poll(() => conversation()?.getAttribute("data-conversation")).toBe("everything");
  const roundAt = (id: string) =>
    conversation()?.querySelector<HTMLElement>(`[data-conversation-round="${CSS.escape(id)}"]`) ??
    null;
  await expect.poll(() => roundAt(sent.id) !== null).toBe(true);
  await stageAtRest();
  const scroller = () => {
    let at = conversation()?.parentElement ?? null;
    while (
      at &&
      !(at.scrollHeight > at.clientHeight + 1 && getComputedStyle(at).overflowY !== "visible")
    )
      at = at.parentElement;
    if (!at) throw new Error("No scroller holds the conversation");
    return at;
  };
  const anchor = () => {
    const box = scroller().getBoundingClientRect();
    const round = [
      ...(conversation()?.querySelectorAll<HTMLElement>("[data-conversation-round]") ?? []),
    ].find((r) => r.getBoundingClientRect().top >= box.top);
    if (!round) throw new Error("No round in the box");
    return { id: round.dataset.conversationRound ?? "", top: round.getBoundingClientRect().top };
  };

  // While the answer is awaited the reader scrolls up to an earlier round.
  scroller().scrollTop -= 600;
  await frames();
  await frames();
  const left = anchor();
  expect(left.id).not.toBe(sent.id);

  // The reply comes in words alone: the strip reads it, which spends the awaited answer, and the
  // turn's end reads the conversation again.
  rounds = [message(31, "Mark 31 read 2.6 m, the lowest of the morning."), ...rounds.slice(1)];
  await shell().loadStripPage();
  await expect.poll(() => shell().conversation?.answering).toBeUndefined();
  expect(shell().conversation).not.toBeNull();
  const readsBefore = reads;
  useShellStore.setState({ firstmateBusy: false });
  await expect.poll(() => reads).toBeGreaterThan(readsBefore);
  await frames();
  await frames();
  expect(
    Math.abs((roundAt(left.id)?.getBoundingClientRect().top ?? Number.NaN) - left.top),
    "the round the reader stood at stays where they left it",
  ).toBeLessThan(2);

  // Left in Cards, the conversation shows every round again for the next message sent.
  await userEvent.click(page.getByRole("radio", { name: "Cards", exact: true }));
  await expect.poll(() => conversation()?.getAttribute("data-conversation")).toBe("cards");
  const next = message(32, null);
  send(next);
  await expect.poll(() => conversation()?.getAttribute("data-conversation")).toBe("everything");
  await expect.poll(() => roundAt(next.id) !== null).toBe(true);
});
