import type { Card } from "@shared/cards";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { type FakeBridge, fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inCardBody, inShown, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent: v0.8.24 keeps the reading place when a revision adds the Revised line above a card's words, and More room
 * for cards (FORK-1560) draws that line inside the scrolling body, "the line being read stays where it is". So on a
 * maximized card read down, with its bars in sight or away, the words stay where they are as the line comes and goes.
 */

const TITLE = "Compare the two release plans";
const PARAGRAPH =
  "I recommend the second plan: it keeps billing and login in one release, so people sign in once and see one set of changes, and the support team answers one question instead of two, which is the whole point of the change.";
const BODY = Array.from(
  { length: 40 },
  (_, at) => `<h3 data-part="${at}">Part ${at}</h3><p>${PARAGRAPH} (${at})</p>`,
).join("");

const body = () => inShown("[data-card-body]");
const away = () => document.documentElement.hasAttribute("data-card-bars-away");
const lead = () => inShown("[data-card-scroll-lead]").offsetHeight;

async function frames(count = 4): Promise<void> {
  for (let i = 0; i < count; i++) await new Promise((done) => requestAnimationFrame(done));
}

/** How far down the window a part of the card's words stands. */
async function partTop(part: number): Promise<number> {
  const inFrame = await inCardBody(
    TITLE,
    (at: number) => document.querySelector(`[data-part="${at}"]`)?.getBoundingClientRect().top ?? 0,
    part,
  );
  return inShown("[data-card-body] iframe").getBoundingClientRect().top + inFrame;
}

async function readDown(by: number, step: number): Promise<void> {
  for (let gone = 0; gone < by; gone += step) {
    body().scrollTop += step;
    await frames(2);
  }
}

/** The card maximized and drawn as it stood before its revision, and the stack that carries the revised card. */
async function openMaximized(): Promise<{ bridge: FakeBridge; before: Card[]; revised: Card[] }> {
  const home = subscribed(
    await seededHome({
      cards: [{ title: TITLE, body: BODY, revised: `${BODY}<p>One more question came up.</p>` }],
    }),
  );
  const revised = home["inf:cards:list"] as Card[];
  const before = revised.map(({ changes: _, ...card }) => card as Card);
  home["inf:cards:list"] = before;
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:window:control", { maximized: false });
  await page.viewport(1571, 985);
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await stageAtRest();
  inShown("[data-card-size-toggle]").click();
  await stageAtRest();
  return { bridge, before, revised };
}

/** Draws the card in one column or two and returns it to its top, with every bar in sight. */
async function atTopIn(columns: 1 | 2): Promise<void> {
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  body().scrollTop = 0;
  await expect.poll(away).toBe(false);
  useShellStore.setState({ magazineColumns: columns === 2 });
  await expect
    .poll(() => inCardBody(TITLE, () => document.documentElement.hasAttribute("data-inf-columns")))
    .toBe(columns === 2);
  await stageAtRest();
  await expect.poll(() => body().scrollHeight - body().clientHeight).toBeGreaterThan(900);
  body().scrollTop = 0;
  await frames(8);
}

test("a revision moves no word of a maximized card being read, its bars away or in sight", {
  timeout: 90_000,
}, async () => {
  const { bridge, before, revised } = await openMaximized();
  const { placeWritten } = await import("../../src/renderer/src/app/stage/fork_readingRoom");
  for (const columns of [1, 2] as const)
    for (const barsAway of [true, false]) {
      const state = `${columns} column(s), bars ${barsAway ? "away" : "in sight"}`;
      await atTopIn(columns);
      if (barsAway) await readDown(480, 12);
      else {
        // A place written in one go is not the person reading down, so the bars stay.
        body().scrollTop = 480;
        placeWritten(body());
        await frames();
      }
      expect(away(), state).toBe(barsAway);
      const words = await partTop(4);
      const unrevised = lead();

      bridge.push("inf:cards", revised);
      await expect.poll(lead, { message: state }).toBeGreaterThan(unrevised);
      await frames();
      expect.soft(Math.abs((await partTop(4)) - words), `${state}, revised`).toBeLessThan(1.5);
      expect(away(), state).toBe(barsAway);

      bridge.push("inf:cards", before);
      await expect.poll(lead, { message: state }).toBe(unrevised);
      await frames();
      expect.soft(Math.abs((await partTop(4)) - words), `${state}, line gone`).toBeLessThan(1.5);
      expect(away(), state).toBe(barsAway);
    }
});
