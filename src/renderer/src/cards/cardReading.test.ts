import { describe, expect, it } from "vitest";
import {
  applyEvent,
  IDLE_READING,
  moveReading,
  pauseReading,
  playReading,
  type Reading,
  startReading,
  threadLines,
} from "./cardReading";

// INA-167's approved plan, the Mac part: the rules of a reading the browser test (tests/browser/card-read-aloud.test.tsx)
// does not reach through the window - a card's thread read in place of its body, an event that names another card,
// and a line moved to while paused.

const LINES = ["The weekly report is ready to send", "It goes to the team page.", "Choices"];

function reading(card = "report"): Reading {
  return startReading(IDLE_READING, card, LINES, true).reading;
}

describe("threadLines", () => {
  // docs/ios.md, "Reading a card aloud": with the thread showing, the speaker reads it in place of the body.
  it("reads the title, then who wrote each message before its words, run together on one line each", () => {
    expect(
      threadLines("  The weekly report\nis ready ", [
        { who: "You", words: "Can it go out on Friday?" },
        { who: "First mate", words: "Yes. I will send it\n\nat nine." },
      ]),
    ).toEqual([
      "The weekly report is ready",
      "You:",
      "Can it go out on Friday?",
      "First mate:",
      "Yes. I will send it at nine.",
    ]);
  });
});

describe("a reading's events", () => {
  // INA-181: the Mac stops on the same events as the phone, each about the card read; another card's leave it be.
  it("stops when the card read is answered, closed or revised, and not for another card's", () => {
    for (const kind of ["answered", "closed", "revised"] as const) {
      expect(applyEvent(reading(), { kind, card: "build" })).toEqual({
        reading: reading(),
        effect: "none",
      });
      expect(applyEvent(reading(), { kind, card: "report" })).toEqual({
        reading: IDLE_READING,
        effect: "halt",
      });
    }
  });
});

describe("moving while paused", () => {
  // The captain's "It should allow jumping around via a tap": a jump while paused waits for Play, then plays there.
  it("says nothing until Play, then says the line moved to", () => {
    const paused = pauseReading(reading()).reading;
    const moved = moveReading(paused, 2);
    expect(moved).toEqual({ reading: { ...paused, index: 2 }, effect: "none" });
    expect(playReading(moved.reading)).toEqual({
      reading: { ...paused, phase: "reading", index: 2 },
      effect: { speak: 2 },
    });
  });
});
