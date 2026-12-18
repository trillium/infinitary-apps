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
 * over it, as a card does, so a turn often starts behind them; closed
 * mid-turn, the still comes back showing the first mate at work. The defect
 * this holds: that still kept showing work after the turn had ended.
 */

const TITLE = "Nightly backup";

const label = () => characters()[0]?.getAttribute("aria-label");
const picture = () => characters()[0]?.toDataURL();

async function drawingFrames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame++)
    await new Promise((done) => requestAnimationFrame(done));
}

test("under reduced motion a still shown again mid-turn draws the first mate idle once the turn ends", async () => {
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
  expect([...new Set(bridge.unanswered)]).toEqual([]);
}, 60_000);
