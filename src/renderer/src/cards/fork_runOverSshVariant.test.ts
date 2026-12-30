import type { CardAction } from "@shared/cards";
import { TERMINAL_STEP_OP } from "@shared/terminalStep";
import { describe, expect, it } from "vitest";
import { runOverSshVariant } from "./fork_runOverSshVariant";

/**
 * Intent (a fault of FORK-1293's Run on a computer, seen in its picture of a
 * window joined from another computer): a step card keeps one primary
 * button. Before, such a window never read the step's own run button, so Run
 * over SSH was its one primary; with the switch on it reads Run on a computer
 * too, and both drew as primary.
 */

const STEP = "task-rebuild:3";

const NOT_NOW: Pick<CardAction, "effect"> = {};
const RAN_IT_MYSELF: Pick<CardAction, "effect"> = {
  effect: { kind: "host", op: "confirm-required-action", arg: STEP },
};
const RUN_ON_A_COMPUTER: Pick<CardAction, "effect"> = {
  effect: {
    kind: "host",
    op: TERMINAL_STEP_OP,
    arg: JSON.stringify({ task: "task-rebuild", generation: 3, on: ["this-mac"] }),
  },
};

describe("Run over SSH beside a step card's own buttons", () => {
  it("steps down to secondary where the window reads the step's run button", () => {
    expect(runOverSshVariant([NOT_NOW, RAN_IT_MYSELF, RUN_ON_A_COMPUTER])).toBe("secondary");
  });

  it("stays the primary button where the window reads no run button", () => {
    expect(runOverSshVariant([NOT_NOW, RAN_IT_MYSELF])).toBe("primary");
  });
});
