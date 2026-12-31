import { describe, expect, it } from "vitest";
import { pointFrom } from "./fork_screenCommands";

// Source: FORK-1806 part screen-moves: `screen scroll` takes a fraction, a heading, an anchor, top or end.
describe("a point as the terminal writes it", () => {
  it("reads top and end, an #anchor and a fraction from 0 to 1", () => {
    expect(pointFrom("top", undefined)).toEqual({ edge: "top" });
    expect(pointFrom("end", undefined)).toEqual({ edge: "end" });
    expect(pointFrom("#risk", undefined)).toEqual({ anchor: "risk" });
    expect(pointFrom("0.5", undefined)).toEqual({ fraction: 0.5 });
  });

  it("reads anything else as a heading's words, and --heading forces words that look like a number", () => {
    expect(pointFrom("What changed", undefined)).toEqual({ heading: "What changed" });
    expect(pointFrom("2", undefined)).toEqual({ heading: "2" });
    expect(pointFrom("", "0.5")).toEqual({ heading: "0.5" });
  });
});
