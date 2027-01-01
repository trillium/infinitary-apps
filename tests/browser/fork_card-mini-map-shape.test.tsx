import type { ConversationPageRequest, ConversationRound } from "@shared/conversation";
import type { CrewLine } from "@shared/crewTranscript";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { inShown, SHOWN_ENTRY, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent: the captain's "the mini map feature ... kind of like loads last minute for conversations
 * ... it should have the ability to know the shape of it, even if it's not ready yet ... like have
 * caches of stuff already" (docs/renderer.md, "The card mini-map"). The conversation opens with the
 * rounds the window already read, its map drawn with them and with no wait for idle time; the
 * rounds it has not drawn stand on the map by their own shapes, within 5% of the height they draw
 * at, as the lines of a task's Crewmate tab do; and rounds drawn once keep their drawing on the map
 * when they are not. Data: the captain's messages and choices about a quarterly export, and the
 * session of the crewmate that trimmed it.
 */

const TASK = "export-files-task";
const START = Date.UTC(2026, 11, 7, 9);
const SENTENCES = [
  "The quarterly export holds the report as a spreadsheet, the same figures as a printable page, and the raw rows.",
  "Only the first two are opened now.",
  "The raw rows are still built every time, which takes eleven minutes of the forty the export runs, and they make the archive four times larger than the two files people read.",
  "Finance opens the spreadsheet to check the totals and prints the page for the meeting.",
] as const;
const ASKS = [
  "Which files does the quarterly export build?",
  "ok",
  "Who still opens the raw rows? If nobody does, take them out of the export and tell finance before Monday, so that nobody looks for a file that is no longer there.",
] as const;
/** One to six sentences, every third reply in paragraphs, so rounds stand at many heights as real replies do. */
const reply = (n: number) =>
  Array.from({ length: 1 + (n % 6) }, (_, i) => SENTENCES[(n + i) % 4]).join(
    n % 3 === 0 ? "\n\n" : " ",
  );
/** Newest first, as the core pages them. */
const ROUNDS: ConversationRound[] = Array.from({ length: 90 }, (_, i): ConversationRound => {
  const n = 90 - i;
  const id = `r${n}`;
  const at = START + n * 240_000;
  const card = {
    id: `c${n}`,
    title: "Should the raw rows leave the export?",
    presentation: "decision" as const,
  };
  if (n % 5 === 2) return { id, at, kind: "choice", label: "Take them out", card };
  if (n % 7 === 3)
    return {
      id,
      at,
      kind: "reply",
      card,
      you: ASKS[n % 3] ?? ASKS[0],
      answer: { who: "crewmate", text: reply(n), at: at + 1_000 },
    };
  return {
    id,
    at,
    kind: "message",
    you: ASKS[n % 3] ?? ASKS[0],
    reply: { text: reply(n), eligibility: "completed" },
  };
});
const SESSION: CrewLine[] = Array.from({ length: 300 }, (_, i): CrewLine => {
  const at = START + i * 20_000;
  const id = `l${i + 1}`;
  if (i === 0)
    return { kind: "brief", id, at, text: "Goal: trim the export to the files the team reads." };
  if (i % 9 === 4)
    return { kind: "sent", id, at, from: "captain", text: ASKS[i % 3] ?? ASKS[0], queued: false };
  if (i % 3 === 0) return { kind: "said", id, at, text: reply(i) };
  return {
    kind: "tool",
    id,
    at,
    name: i % 3 === 1 ? "Read" : "Bash",
    target: i % 3 === 1 ? `src/export/part${i % 12}.ts` : "pnpm test export",
    reading: "Checking the export's parts",
    result: {
      ref: `r${i}`,
      lines: 8,
      preview: " Tests  22 passed (22)",
      error: false,
      pictures: [],
    },
  };
});

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const conversation = () => inShown("[data-card-body]");
const log = () => inShown("[data-crew-log]");
const drawnRounds = () => document.querySelectorAll(`${SHOWN_ENTRY} [data-conversation-round]`);
const canvas = () =>
  document.querySelector<HTMLCanvasElement>(`${SHOWN_ENTRY} [data-card-mini-map] canvas`);

/**
 * The share of the drawing's pixel rows, from `from` to `to` of its height, that hold any ink in the
 * first tenth of the map's width, where answers and a transcript's words begin, and in the last,
 * where the captain's bubbles end.
 */
function lanes(from = 0, to = 1): { start: number; end: number } {
  const on = canvas();
  const paint = on?.getContext("2d");
  if (!on || !paint || on.height < 2) return { start: 0, end: 0 };
  const first = Math.floor(on.height * from);
  const rows = Math.max(1, Math.floor(on.height * to) - first);
  const wide = Math.floor(on.width / 10);
  const share = (left: number) => {
    const { data } = paint.getImageData(left, first, wide, rows);
    let inked = 0;
    for (let row = 0; row < rows; row++)
      for (let x = 0; x < wide; x++)
        if ((data[(row * wide + x) * 4 + 3] ?? 0) > 8) {
          inked++;
          break;
        }
    return inked / rows;
  };
  return { start: share(0), end: share(on.width - wide) };
}

/** Where the rows above the drawn ones end, as a share of the scroller's height. */
function undrawnShare(scroller: HTMLElement): number {
  const space = scroller.querySelector<HTMLElement>(
    ":is([data-conversation-rounds],[data-crew-rows]) > [aria-hidden]:first-child",
  );
  return space ? space.getBoundingClientRect().height / scroller.scrollHeight : 0;
}

/** The map's drawing once it has stopped changing. */
async function settledDrawing(): Promise<{ height: number; inked: number }> {
  const read = () => {
    const on = canvas();
    const data = on?.getContext("2d")?.getImageData(0, 0, on.width, on.height).data ?? [];
    let inked = 0;
    for (let at = 3; at < data.length; at += 4) if ((data[at] ?? 0) > 60) inked++;
    return { height: on?.height ?? 0, inked };
  };
  let was = read();
  await expect
    .poll(
      () => {
        const now = read();
        const same = now.inked > 0 && now.height === was.height && now.inked === was.inked;
        was = now;
        return same;
      },
      { interval: 1_000, timeout: 15_000 },
    )
    .toBe(true);
  return was;
}

test("a conversation's map shows with its first rounds, undrawn rounds and lines stand on it by their own shapes, and drawn ones keep their drawing", async () => {
  const bridge = fakeBridge(subscribed(await seededHome({ notes: [] })));
  // The strip above the message box reads the newest twelve; the conversation's own read waits.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  bridge.answer("inf:conversation:thread", async (request?: ConversationPageRequest) => {
    if (request?.limit === undefined) await held;
    const from = request?.before ? ROUNDS.findIndex((r) => r.id === request.before?.id) + 1 : 0;
    const to = from + (request?.limit ?? 90);
    return { rounds: ROUNDS.slice(from, to), more: to < ROUNDS.length };
  });
  bridge.answer("inf:tasks:crewmate", () => ({
    taskId: TASK,
    earlier: 0,
    revision: "1",
    lines: SESSION,
  }));
  await page.viewport(1_400, 800);
  await openWindow(bridge);
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  const find = await import("../../src/renderer/src/cards/cardFind");
  await expect.poll(() => useShellStore.getState().stripPage?.rounds.length).toBe(12);
  await document.fonts.ready;

  // Section: it opens with the twelve rounds the window holds, and the map draws them while the
  // core has not answered and no idle time comes.
  const idle = window.requestIdleCallback;
  window.requestIdleCallback = () => 0;
  useShellStore.getState().openConversation();
  await expect.poll(() => drawnRounds().length).toBeGreaterThan(3);
  await expect.poll(() => lanes().start).toBeGreaterThan(0.1);
  expect(lanes().end).toBeGreaterThan(0.05);
  window.requestIdleCallback = idle;

  // Section: the other rounds read, most are not drawn, and the map shows their answers at the
  // start and the captain's words at the end, with room between them, where a block stood before.
  release();
  await expect
    .poll(() =>
      document
        .querySelector("[data-conversation-rounds]")
        ?.getAttribute("data-conversation-rounds"),
    )
    .toBe("90");
  await stageAtRest();
  await settledDrawing();
  expect(drawnRounds().length).toBeLessThan(40);
  const above = undrawnShare(conversation());
  expect(above).toBeGreaterThan(0.6);
  const undrawn = lanes(0, above);
  expect(undrawn.start).toBeGreaterThan(0.2);
  expect(undrawn.start).toBeLessThan(0.8);
  expect(undrawn.end).toBeGreaterThan(0.1);
  expect(undrawn.end).toBeLessThan(0.6);

  // Section: drawn whole, as Find in this card draws them, the rounds stand within 5% of that height.
  const guessed = conversation().scrollHeight;
  find.openCardFind(false);
  await expect.poll(() => drawnRounds().length).toBe(90);
  await nextFrame();
  await nextFrame();
  const real = conversation().scrollHeight;
  expect(Math.abs(guessed - real) / real).toBeLessThan(0.05);

  // Section: drawn once, the rounds keep their drawing on the map when the list lets them go.
  const whole = await settledDrawing();
  find.closeCardFind();
  await expect.poll(() => drawnRounds().length).toBeLessThan(40);
  await settledDrawing();
  conversation().scrollTop = 0;
  await expect.poll(() => undrawnShare(conversation())).toBeGreaterThan(0.6);
  const kept = await settledDrawing();
  expect(kept.height).toBe(whole.height);
  expect(Math.abs(kept.inked - whole.inked) / whole.inked).toBeLessThan(0.02);

  // Section: a task's Crewmate tab stands its undrawn lines on the map the same way.
  useShellStore.getState().openCrewmateView(TASK);
  await expect.poll(() => document.querySelector(`${SHOWN_ENTRY} [data-crew-id]`)).not.toBeNull();
  await stageAtRest();
  await settledDrawing();
  const earlier = undrawnShare(log());
  expect(earlier).toBeGreaterThan(0.6);
  const session = lanes(0, earlier);
  expect(session.start).toBeGreaterThan(0.2);
  expect(session.start).toBeLessThan(0.9);
  const guessedLog = log().scrollHeight;
  find.openCardFind(false);
  await expect.poll(() => log().querySelectorAll("[data-crew-id]").length).toBe(SESSION.length);
  await nextFrame();
  await nextFrame();
  const realLog = log().scrollHeight;
  expect(Math.abs(guessedLog - realLog) / realLog).toBeLessThan(0.05);
}, 90_000);
