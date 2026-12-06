import type { Card } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { seedTask } from "../tasks/seedTask";

// The captain asked for a card id in the chat to become a link (INA-280's
// plan, part 1). The computer says which ids it keeps a card for and where, so
// words such as `card-in-front` stay plain and a link opens as a tile does.

describe("cards named by id", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("says where each kept card is and leaves out an id that names no card and a card held off the stage", () => {
    const { tasks, make } = setup();
    seedTask(tasks, { id: "t1", title: "Link card ids", status: "running" });
    const cards = make();
    const emit = (id: string, title: string) =>
      cards.emitCrewmateCard(
        "t1",
        { id, title, body: "<p>Words.</p>", actions: [{ id: "go", label: "Go", default: true }] },
        "Link card ids",
        "model",
      );
    const onStage = emit("card-t1-on-stage", "On the stage");
    const asideId = emit("card-t1-put-aside", "Put aside");
    const endedId = emit("card-t1-ended", "Ended by a choice");
    cards.resolve(cards.get(endedId) as Card, "go", "go", undefined, "crewmate");
    // A crewmate's card shows once its author closes out; the next one stays held until it does.
    cards.closeOut({ kind: "crewmate", taskId: "t1" }, "report");
    cards.setMinimized(asideId, true);
    const held = cards.emitCrewmateCard(
      "t1",
      {
        id: "card-t1-held",
        title: "Held",
        body: "<p>Words.</p>",
        holdsPlace: true,
        actions: [{ id: "go", label: "Go", default: true }],
      },
      "Link card ids",
      "model",
    );

    expect(
      cards.ended.named([onStage, asideId, endedId, held, "card-in-front", "card-reply", onStage]),
    ).toEqual([
      { id: onStage, title: "On the stage", place: "stage" },
      { id: asideId, title: "Put aside", place: "aside" },
      { id: endedId, title: "Ended by a choice", place: "ended" },
    ]);
    cards.dispose();
  });
});
