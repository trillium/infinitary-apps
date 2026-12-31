import * as m from "@shared/i18n/messages.generated";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runHatAction } from "./hatActions";
import type { PlacedHat } from "./hatAllocator";

/** Intent: the review of FORK-57: a hat act in a card's frame gives the frame the window's focus first, and bring writes into the card's text box the person was in. */

const order: string[] = [];
const controller = {
  hatsAct: vi.fn(async () => {
    order.push("act");
    return "done" as const;
  }),
  hatsInsert: vi.fn(async (_text: string) => {
    order.push("insert");
    return "done" as "done" | "none" | "locked";
  }),
};
const frame = { isConnected: true };
let returnFrame: unknown = null;

vi.mock("../plugins/frames/frameFocus", () => ({
  controllerOf: () => controller,
  focusFrame: () => order.push("focus"),
  giveFocusBack: () => order.push("giveBack"),
}));
// The window's store, which this file reaches through cardTake, follows rereadHats as it loads.
vi.mock("./hatsState", () => ({ hatReturnFrame: () => returnFrame, rereadHats: () => {} }));

function hatInFrame(): PlacedHat {
  return {
    word: "docs",
    from: 5,
    to: 9,
    line: {
      text: "Ship docs today",
      inFrame: { frame, seq: 4, index: 2, scale: 1, writable: 1 },
    },
  } as unknown as PlacedHat;
}

describe("hat actions in a card's frame", () => {
  it("brings a word of the window itself into the card's text box the person was in", async () => {
    returnFrame = frame;
    const windowHat = {
      word: "alpha",
      line: { field: null, inFrame: null, segments: [] },
    } as unknown as PlacedHat;
    const outcome = runHatAction("bring", windowHat, null);
    if (!("later" in outcome)) throw new Error("expected a later outcome");
    expect(await outcome.later).toBeNull();
    expect(controller.hatsInsert).toHaveBeenCalledWith("alpha");
  });

  beforeEach(() => {
    order.length = 0;
    returnFrame = null;
    vi.clearAllMocks();
  });

  it("gives the frame focus before every act, since a page may click or edit only while its frame holds focus", async () => {
    for (const action of ["follow", "take", "chuck", "change"] as const) {
      order.length = 0;
      const outcome = runHatAction(action, hatInFrame(), null);
      if (!("later" in outcome)) throw new Error("expected a later outcome");
      await outcome.later;
      expect(order).toEqual(["focus", "act"]);
    }
  });

  it("brings a word into the card's text box the person was in, and says when it cannot", async () => {
    returnFrame = frame;
    const outcome = runHatAction("bring", hatInFrame(), null);
    if (!("later" in outcome)) throw new Error("expected a later outcome");
    expect(await outcome.later).toBeNull();
    expect(controller.hatsInsert).toHaveBeenCalledWith("docs");
    expect(order).toEqual(["giveBack", "insert"]);

    controller.hatsInsert.mockResolvedValueOnce("none");
    const noBox = runHatAction("bring", hatInFrame(), null);
    if (!("later" in noBox)) throw new Error("expected a later outcome");
    expect(await noBox.later).toBe(m.hatsNoEditableBox());
    controller.hatsInsert.mockResolvedValueOnce("locked");
    const locked = runHatAction("bring", hatInFrame(), null);
    if (!("later" in locked)) throw new Error("expected a later outcome");
    expect(await locked.later).toBe(m.hatsNotEditableBox());
  });
});
