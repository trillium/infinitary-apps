import { describe, expect, it } from "vitest";
import { trailOutcomeOf, trailRecordSchema } from "./interactionTrail";

/**
 * The interaction trail's outcome (the captain's build request, item 3:
 * "success / no-op / error, with message"), worked out from what a press
 * led to. The motivating press is Show the card on a Waiting-on-you card,
 * which points at a card the window does not hold.
 */
describe("a press's outcome", () => {
  it("is a no-op naming the pointing that declined when nothing in the window changed", () => {
    expect(trailOutcomeOf([{ action: "point.openTask", ok: true, declined: true }], false)).toEqual(
      {
        result: "no-op",
        message: "point.openTask answered false and nothing in the window changed",
      },
    );
  });

  // A fixed bug: a declined Show the card that also brought up any element,
  // such as the key reminder, read success and lost the declined answer.
  it("is a no-op naming the pointing that declined even when the window changed", () => {
    expect(trailOutcomeOf([{ action: "point.showCard", ok: true, declined: true }], true)).toEqual({
      result: "no-op",
      message: "point.showCard answered false, though the window changed",
    });
  });

  it("is a no-op saying no request left the window when the press started none", () => {
    expect(trailOutcomeOf([], false)).toEqual({
      result: "no-op",
      message: "no request left the window and nothing in it changed",
    });
  });

  it("is a success naming each request that answered", () => {
    expect(
      trailOutcomeOf(
        [
          { action: "inf:cards:list", ok: true },
          { action: "point.openTask", ok: true, declined: true },
          { action: "inf:tasks:detail", ok: true },
        ],
        false,
      ),
    ).toEqual({ result: "success", message: "inf:cards:list, inf:tasks:detail answered" });
  });

  it("is a success when the window changed with no request", () => {
    expect(trailOutcomeOf([], true)).toEqual({
      result: "success",
      message: "the window changed without a request",
    });
  });

  it("is an error naming the request that failed, even when another answered", () => {
    expect(
      trailOutcomeOf(
        [
          { action: "inf:cards:list", ok: true },
          { action: "inf:cards:act", ok: false, error: "No card with that id" },
        ],
        true,
      ),
    ).toEqual({ result: "error", message: "inf:cards:act: No card with that id" });
  });

  it("is an error with the window's own error when one came while the press settled", () => {
    expect(
      trailOutcomeOf(
        [{ action: "inf:cards:list", ok: true }],
        true,
        "Cannot read 'id' of undefined",
      ),
    ).toEqual({ result: "error", message: "Cannot read 'id' of undefined" });
  });
});

// Item 6: every record carries the environment stamp; one without it is not a record.
describe("a kept record", () => {
  const press = {
    kind: "interaction",
    id: "3f9a0c1e7b2d4a68",
    at: 1_796_960_812_913,
    via: "press",
    element: "button[data-key-command=board.show-card]",
    card: "c-81d2",
    state: { view: "home", cards: 3, listOpen: false, target: "not-in-window" },
    side: "window",
  };

  it("needs the environment stamp", () => {
    expect(trailRecordSchema.safeParse(press).success).toBe(false);
    expect(
      trailRecordSchema.safeParse({
        ...press,
        env: {
          app: "0.8.17-fork.2",
          build: "14b8f85149feaaa3debcab95240767e51ea35364",
          os: "darwin 26.1 arm64",
          controlled: { app: "0.8.14", contract: "10.1.0", platform: "darwin" },
        },
      }).success,
    ).toBe(true);
  });

  it("refuses a control named by its words", () => {
    expect(
      trailRecordSchema.safeParse({
        ...press,
        element: "button Show the card",
        env: {
          app: "0.8.17",
          build: "source",
          os: "darwin 26.1 arm64",
          controlled: { unread: "" },
        },
      }).success,
    ).toBe(false);
  });
});
