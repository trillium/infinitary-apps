import type { Card } from "@shared/cards";
import { expect, test } from "vitest";
import { commands } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { characters, firstmateIdle } from "./crew";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, shownEntry, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Under reduced motion the first mate is one still frame (docs/renderer.md,
 * "When the figures can be seen"). A sent message brings the conversation up
 * over it, as a card does, so a turn or an emote often starts behind them;
 * closed before it ends, the still comes back showing it. The defect these
 * hold: that still kept showing a turn or an emote after it had ended.
 */

const TITLE = "Nightly backup";

const label = () => characters()[0]?.getAttribute("aria-label");
const picture = () => characters()[0]?.toDataURL();

async function drawingFrames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame++)
    await new Promise((done) => requestAnimationFrame(done));
}

test("under reduced motion a still shown again mid-turn or mid-emote draws the first mate idle once it ends", async () => {
  const home = await seededHome({ title: TITLE });
  const saved = home["inf:cards:list"] as Card[];
  const bridge = fakeBridge(subscribed({ ...home, "inf:cards:list": [] }));
  answerStack(bridge, { ...home, "inf:cards:list": saved });
  await openSize();
  await openWindow(bridge);
  await firstmateIdle();
  await commands.emulateReducedMotion("reduce");
  await firstmateIdle(5_000);

  // The turn starts while a card covers the character.
  bridge.push("inf:cards", saved);
  await expect.poll(() => shownEntry()).not.toBeNull();
  await stageAtRest();
  bridge.push("inf:events", [{ type: "firstmate_state", busy: true }]);
  await expect
    .poll(label, { message: "a turn starts behind the card" })
    .toBe("First mate - working");

  // The card leaves mid-turn: the still is drawn once, showing the turn.
  bridge.push("inf:cards", []);
  await expect.poll(() => shownEntry()).toBeNull();
  await drawingFrames(3);
  expect(label(), "the still shown again mid-turn").toBe("First mate - working");
  const working = picture();

  bridge.push("inf:events", [{ type: "firstmate_state", busy: false }]);
  await expect
    .poll(label, { message: "the turn ends while the still shows" })
    .toBe("First mate - idle");
  expect(picture(), "the still is drawn again").not.toBe(working);

  // Section: an emote starts while a card covers the character; ponder is
  // the longest.
  bridge.push("inf:cards", saved);
  await expect.poll(() => shownEntry()).not.toBeNull();
  await stageAtRest();
  bridge.push("inf:events", [{ type: "firstmate_emote", emote: "ponder" }]);
  await expect
    .poll(label, { message: "an emote starts behind the card" })
    .toBe("First mate - ponder");

  // The card leaves mid-emote: the still is drawn once, showing the emote.
  bridge.push("inf:cards", []);
  await expect.poll(() => shownEntry()).toBeNull();
  await drawingFrames(3);
  expect(label(), "the still shown again mid-emote").toBe("First mate - ponder");
  const pondering = picture();

  await expect
    .poll(label, { message: "the emote ends while the still shows", timeout: 10_000 })
    .toBe("First mate - idle");
  expect(picture(), "the still is drawn again after the emote").not.toBe(pondering);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
}, 60_000);
