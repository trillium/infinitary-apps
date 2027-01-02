import { TERMINAL_RUN_WAIT_MS, TERMINAL_STEP_END_ORDER } from "@shared/terminalStep";
import { expect, it } from "vitest";
import { orderLimitMs } from "./orderLimits";

// Review of the change on v0.8.25: the release ends every order to a computer
// after two hours, and the order that hears a direct run's end
// (docs/required-actions.md, "Run on a computer from any window") is answered
// only when the command ends, which the computer waits for up to a day. Ended
// at two hours, a run still at a password prompt read as one whose result did
// not come back: the step could be pressed again over it, and its exit 0
// never completed the step.
it("lets the order that hears a direct run's end outlast the computer's own wait for that end", () => {
  const limit = orderLimitMs(TERMINAL_STEP_END_ORDER);
  expect(limit).toBeGreaterThan(TERMINAL_RUN_WAIT_MS);
  // A Node timer given a longer delay than a signed 32-bit number holds fires after one millisecond.
  expect(limit).toBeLessThanOrEqual(2 ** 31 - 1);
});
