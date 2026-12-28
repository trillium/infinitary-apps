import { describe, expect, it } from "vitest";
import { cardPressLines } from "./cardPressActions";

// Review FORK-873: the captain's own click on any card button runs this channel,
// so the line records only a press on cited words and never waits in the Settings queue.
describe("the card-press line beside the captain's own card clicks", () => {
  it("runs beside the queue and records only the first mate's act on words", () => {
    const line = cardPressLines["card-press"];
    expect(line.unqueued).toBe(true);
    expect(line.trailOnWords).toBe(true);
  });
});
