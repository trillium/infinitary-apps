import type { Card } from "@shared/cards";
import { hasStaleMark, type StaleFact } from "@shared/staleCards";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { seedTask } from "../tasks/seedTask";

/**
 * What ending and marking a card writes (docs/stale-cards.md), over the real
 * card service, task record and card store. The captain's words: "There are
 * instances where cards are live that are no longer relevant ... I ask or
 * reply to them thinking that they are fresh or current". The case is
 * dotfiles-204's card of Dec 22, overtaken by the captain's 1:11 AM words.
 */
const DECISION = {
  title: "Take mini0 out of the runner pool?",
  body: "<p>Check after merge that the first CI job goes to m1studio1?</p>",
  actions: [
    { id: "keep", label: "Keep it held" },
    { id: "accept", label: "Accept: check after merge", default: true },
  ],
};
// 1:11 AM in the test's time zone, as the captain wrote.
const WROTE: StaleFact = { kind: "captain-wrote", at: new Date(2026, 11, 22, 1, 11).getTime() };

function fixture() {
  const f = setup(undefined, () => 1_000);
  const cards = f.make();
  seedTask(f.tasks, { id: "dotfiles-204", title: "Take mini0 out of the pool", status: "running" });
  const id = cards.emitCrewmateCard("dotfiles-204", DECISION, "m");
  cards.closeOut({ kind: "crewmate", taskId: "dotfiles-204" }, "idle");
  return { ...f, cards, id };
}

/** The captain has the card in front of them, as a card that stays ended needs. */
function seen(cards: ReturnType<typeof fixture>["cards"], id: string) {
  const shown = cards.snapshot().find((entry) => entry.id === id);
  if (shown?.lifecycleId && shown.currentUpdateId)
    cards.seenUpdate(id, shown.lifecycleId, shown.currentUpdateId);
  else cards.seen(id, shown?.offerId as string);
}

describe("a card the stale check ends", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("stays in front of a captain who had seen it, ended, with one Close and the app's line naming the fact", () => {
    const f = fixture();
    seen(f.cards, f.id);
    const card = f.cards.stale.get(f.id) as Card;
    expect(f.cards.stale.end(card, WROTE)).toEqual({ kept: true });
    f.cards.flushBroadcast();
    const kept = f.pushes.at(-1)?.find((entry) => entry.id === f.id);
    expect(kept).toMatchObject({
      actions: [],
      ended: {
        by: "crewmate",
        line: "No longer applies: you wrote about the same work at 1:11 AM. Nothing on it waits on you.",
      },
    });
    expect(kept?.noteDone?.label).toBe("Close");
    expect(f.cards.has(f.id)).toBe(false);
  });

  it("tells whether the stack kept the card: not when the captain never saw it", () => {
    const f = fixture();
    expect(f.cards.stale.end(f.cards.stale.get(f.id) as Card, WROTE)).toEqual({ kept: false });
  });

  it("lifts the task's gate and records the withdrawal", () => {
    const f = fixture();
    expect(f.cards.snapshot().some((entry) => entry.taskId === "dotfiles-204")).toBe(true);
    // The fixture's own emit already synced this task's gate, so only a sync after the end counts.
    const before = f.gates.length;
    f.cards.stale.end(f.cards.stale.get(f.id) as Card, WROTE);
    expect(f.gates.slice(before)).toContain("dotfiles-204");
    expect(f.cards.snapshot().some((entry) => entry.taskId === "dotfiles-204")).toBe(false);
    expect(f.cardStore.chosenAction(f.id)).toBe("no-longer-applies");
  });

  it("leaves a card its author revised while the check read it alone", () => {
    const f = fixture();
    const read = f.cards.stale.get(f.id) as Card;
    f.cards.emitCrewmateCard(
      "dotfiles-204",
      { ...DECISION, id: f.id, body: "<p>Now with the 1:11 AM words in it.</p>" },
      "m",
    );
    expect(f.cards.stale.end(read, WROTE)).toBe(false);
    expect(f.cards.has(f.id)).toBe(true);
  });
});

describe("a marked card that later ends or is resent", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("draws no line about its buttons once it is ended", () => {
    const f = fixture();
    seen(f.cards, f.id);
    f.cards.stale.mark(f.cards.stale.get(f.id) as Card, WROTE);
    f.cards.stale.end(f.cards.stale.get(f.id) as Card, WROTE);
    f.cards.flushBroadcast();
    const kept = f.pushes.at(-1)?.find((entry) => entry.id === f.id) as Card;
    expect(hasStaleMark(kept.body)).toBe(false);
  });

  it("loses the line when its author resends the body it had", () => {
    const f = fixture();
    f.cards.stale.mark(f.cards.stale.get(f.id) as Card, WROTE);
    const marked = f.cards.stale.get(f.id) as Card;
    f.cards.emitCrewmateCard("dotfiles-204", { ...DECISION, id: f.id, body: marked.body }, "m");
    expect(hasStaleMark((f.cards.stale.get(f.id) as Card).body)).toBe(false);
  });
});

describe("a card the stale check could not judge", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gets one line at the top of its body and keeps its buttons; its author's revision clears the line", () => {
    const f = fixture();
    expect(f.cards.stale.mark(f.cards.stale.get(f.id) as Card, WROTE)).toBe(true);
    const marked = f.cards.stale.get(f.id) as Card;
    expect(hasStaleMark(marked.body)).toBe(true);
    expect(marked.body.indexOf("data-inf-stale-card")).toBeLessThan(
      marked.body.indexOf("Check after"),
    );
    expect(marked.actions.map((action) => action.id)).toEqual(["keep", "accept"]);

    f.cards.emitCrewmateCard(
      "dotfiles-204",
      { ...DECISION, id: f.id, body: "<p>Revised: the first CI job goes to m1studio1.</p>" },
      "m",
    );
    expect(hasStaleMark((f.cards.stale.get(f.id) as Card).body)).toBe(false);
  });
});
