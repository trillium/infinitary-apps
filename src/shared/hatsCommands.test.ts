import { describe, expect, it } from "vitest";
import { KEYBOARD_COMMANDS } from "./keyboardCommands";

/**
 * Intent (FORK-1320, approved part pane-shapes): command search lists "Swap
 * hats with <pane>" for each paired pane, so a person can swap by name and a
 * voice program can run it with `window run`.
 */
describe("the swap commands", () => {
  it("are listed in command search, one for each paired pane", () => {
    expect(
      [
        KEYBOARD_COMMANDS["hats.swap-activity"],
        KEYBOARD_COMMANDS["hats.swap-automation"],
        KEYBOARD_COMMANDS["hats.swap-inference-use"],
      ].map((command) => command.label),
    ).toEqual([
      "Swap hats with Activity",
      "Swap hats with Automation",
      "Swap hats with Inference use",
    ]);
  });
});
