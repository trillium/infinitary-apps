import { cardPlaceWords } from "@shared/cardPlace";
import { type Card, onStage } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { freshDatabase } from "../../../tests/helpers/database";
import { seedTask } from "../tasks/seedTask";

// FORK-440's approved plan: Snooze is Put aside with a return time. The
// captain's words: "the snoozed card leaves the stack and comes back when due".

const decision = {
  title: "Which way?",
  body: "<p>Two ways to go.</p>",
  actions: [
    { id: "left", label: "Left" },
    { id: "right", label: "Right", default: true },
  ],
};

const HOUR = 3_600_000;
const LA = "America/Los_Angeles";
// Sunday 10:00 AM in Los Angeles.
const START = Date.parse("2026-12-13T18:00:00Z");

function world() {
  let clock = START;
  const f = setup(freshDatabase(), () => clock);
  seedTask(f.tasks, { id: "launch", title: "Prepare the launch checklist", status: "idle" });
  const cards = f.make();
  const id = cards.emitCrewmateCard("launch", { ...decision, id: "launch-choice" }, "m");
  cards.closeOut({ kind: "crewmate", taskId: "launch" }, "report");
  cards.flushBroadcast();
  return {
    ...f,
    cards,
    id,
    at: (ms: number) => {
      clock = ms;
    },
  };
}

describe("snoozing a card", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("puts the card aside until the time, keeps it through a restart and says so to its author", () => {
    const w = world();
    const result = w.cards.snooze(w.id, { choice: "tonight", zone: LA });
    // 9:00 PM on Sunday in Los Angeles.
    expect(result).toEqual({ until: Date.parse("2026-12-14T05:00:00Z") });
    const card = w.cards.get(w.id) as Card;
    expect(card).toMatchObject({
      minimized: true,
      snoozedUntil: Date.parse("2026-12-14T05:00:00Z"),
    });
    expect(onStage(card)).toBe(true);
    const place = w.cards.place(w.id);
    expect(place).toEqual({ place: "aside", until: card.snoozedUntil });
    expect(cardPlaceWords(place as NonNullable<typeof place>, () => "")).toBe(
      "aside: snoozed by the captain until 2026-12-14T05:00:00.000Z, so it is off their stack until then; it comes back on its own, and you bring it back early only when the captain asks",
    );
    expect(w.make().get(w.id)).toMatchObject({ minimized: true, snoozedUntil: card.snoozedUntil });
    w.cards.dispose();
  });

  it("returns the card on top once it is due and not before", () => {
    const w = world();
    const other = w.cards.emitCrewmateCard("launch", { ...decision, id: "second-choice" }, "m");
    w.cards.closeOut({ kind: "crewmate", taskId: "launch" }, "idle");
    // The usual case: the captain looked at the card, then snoozed it.
    const shown = () => w.cards.snapshot().find((card) => card.id === w.id) as Card;
    const looked = shown();
    w.cards.seenUpdate(w.id, looked.lifecycleId as string, looked.currentUpdateId as string);
    expect(shown().currentUpdateSeen).toBe(true);
    w.cards.snooze(w.id, { choice: "hour", zone: LA });
    const due = START + HOUR;
    w.at(due - 1);
    w.cards.releaseSnoozed();
    expect(w.cards.get(w.id)).toMatchObject({ minimized: true, snoozedUntil: due });
    w.at(due);
    w.cards.releaseSnoozed();
    const back = w.cards.get(w.id) as Card;
    expect(back.minimized).toBeUndefined();
    expect(back.snoozedUntil).toBeUndefined();
    expect(back.priority).toBeGreaterThan((w.cards.get(other) as Card).priority);
    // The return asks what the card asked before, with only the app's own lines between, so it is a quiet
    // revision (INF-11335, docs/card-threads.md "A quiet revision") and reads as seen.
    expect(shown().currentUpdateSeen).toBe(true);
    // A restart reads the same: nothing is left snoozed.
    expect(w.make().get(w.id)).toMatchObject({ priority: back.priority });
    expect(w.make().get(w.id)?.snoozedUntil).toBeUndefined();
    w.cards.dispose();
  });

  it("keeps the snooze through its author's revision and its first mate's and crewmate's thread lines, and ends it when the captain brings the card back", () => {
    const w = world();
    w.cards.snooze(w.id, { choice: "tomorrow", zone: LA });
    const until = w.cards.get(w.id)?.snoozedUntil;
    expect(until).toBe(Date.parse("2026-12-14T16:00:00Z"));
    w.cards.emitCrewmateCard(
      "launch",
      { ...decision, id: w.id, body: "<p>Friday keeps the review.</p>" },
      "m",
    );
    w.cards.closeOut({ kind: "crewmate", taskId: "launch" }, "idle");
    expect(w.cards.get(w.id)).toMatchObject({
      body: "<p>Friday keeps the review.</p>",
      minimized: true,
      snoozedUntil: until,
    });
    w.cards.addMessage(w.id, "firstmate", "Signed in; go on to step 2.");
    w.cards.addMessage(w.id, "crewmate", "Done with the review.");
    w.cards.closeOut({ kind: "crewmate", taskId: "launch" }, "report");
    expect(w.cards.get(w.id)).toMatchObject({ minimized: true, snoozedUntil: until });
    w.cards.setMinimized(w.id, false);
    expect(w.cards.get(w.id)?.minimized).toBeUndefined();
    expect(w.cards.get(w.id)?.snoozedUntil).toBeUndefined();
    w.cards.dispose();
  });

  it("replaces the time when snoozed again, and refuses what cannot be snoozed", () => {
    const w = world();
    w.cards.snooze(w.id, { choice: "hour", zone: LA });
    w.cards.snooze(w.id, { choice: "tomorrow", zone: LA });
    expect(w.cards.get(w.id)?.snoozedUntil).toBe(Date.parse("2026-12-14T16:00:00Z"));
    expect(w.cards.snooze("no-such-card", { at: START + HOUR })).toEqual({
      refusal: "No open card no-such-card.",
    });
    expect(w.cards.snooze(w.id, { at: START - 1 })).toEqual({ refusal: "That time has passed." });
    w.cards.dispose();
  });

  it("refuses an author's button named snooze, which is the app's own", () => {
    const w = world();
    expect(() =>
      w.cards.emitCrewmateCard(
        "launch",
        { ...decision, id: "own-snooze", actions: [{ id: "snooze", label: "Later" }] },
        "m",
      ),
    ).toThrow('Card refused: action id "snooze" belongs to the app');
    w.cards.dispose();
  });
});
