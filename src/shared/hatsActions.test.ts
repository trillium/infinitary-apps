import { describe, expect, it } from "vitest";
import { ACTIONS } from "./actions";

/**
 * Intent: word separators and hat stability are settings (the captain's answer on
 * the Cursorless hats card, Dec 17), which the first mate can set when asked as
 * it sets the other Cursorless rows: one of the two alone leaves the other as saved.
 */
describe("the first mate's Cursorless word separators and hat stability line", () => {
  const action = ACTIONS["cursorless-engine"];
  const saved = { wordSeparators: ["_"], hatStability: "balanced" };

  it("changes only when asked, through the row's own channels", () => {
    expect(action.tier).toBe("asked");
    expect(action.change).toBe("inf:settings:cursorless-engine:set");
    expect(action.current).toBe("inf:settings:cursorless-engine:get");
  });

  it("sets one of the two and keeps the other as saved", () => {
    const separators = { wordSeparators: ["_", "-"] };
    expect(action.value.safeParse(separators).success).toBe(true);
    expect(action.toRequest(separators, saved, (path) => path)).toEqual([
      { wordSeparators: ["_", "-"], hatStability: "balanced" },
    ]);
    expect(action.done(separators)).toBe("Cursorless word separators _ -");
    const stability = { hatStability: "greedy" };
    expect(action.value.safeParse(stability).success).toBe(true);
    expect(action.toRequest(stability, saved, (path) => path)).toEqual([
      { wordSeparators: ["_"], hatStability: "greedy" },
    ]);
    expect(action.done(stability)).toBe("hat stability greedy");
    expect(action.readValue(saved)).toEqual(saved);
  });

  it("refuses a value naming neither, a separator longer than one character, and a stability VS Code lacks", () => {
    expect(action.value.safeParse({}).success).toBe(false);
    expect(action.value.safeParse({ wordSeparators: ["__"] }).success).toBe(false);
    expect(action.value.safeParse({ wordSeparators: [" "] }).success).toBe(false);
    expect(action.value.safeParse({ hatStability: "eager" }).success).toBe(false);
  });
});
