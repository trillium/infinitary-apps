import { describe, expect, it } from "vitest";
import { ACTIONS } from "./actions";

/**
 * Intent: word separators are a setting (the captain's answer on the Cursorless
 * hats card, Dec 17), which the first mate can set when asked as it sets the
 * other Cursorless rows.
 */
describe("the first mate's Cursorless word separators line", () => {
  const action = ACTIONS["cursorless-engine"];
  const saved = { wordSeparators: ["_"] };

  it("changes only when asked, through the row's own channels", () => {
    expect(action.tier).toBe("asked");
    expect(action.change).toBe("inf:settings:cursorless-engine:set");
    expect(action.current).toBe("inf:settings:cursorless-engine:get");
  });

  it("sets the separators and names them when done", () => {
    const separators = { wordSeparators: ["_", "-"] };
    expect(action.value.safeParse(separators).success).toBe(true);
    expect(action.toRequest(separators, saved, (path) => path)).toEqual([
      { wordSeparators: ["_", "-"] },
    ]);
    expect(action.done(separators)).toBe("Cursorless word separators _ -");
    expect(action.done({ wordSeparators: [] })).toBe("Cursorless word separators none");
    expect(action.readValue(saved)).toEqual(saved);
  });

  it("refuses an empty value, a separator longer than one character or a space, and a hat stability", () => {
    expect(action.value.safeParse({}).success).toBe(false);
    expect(action.value.safeParse({ wordSeparators: ["__"] }).success).toBe(false);
    expect(action.value.safeParse({ wordSeparators: [" "] }).success).toBe(false);
    expect(action.value.safeParse({ wordSeparators: ["_"], hatStability: "greedy" }).success).toBe(
      false,
    );
  });
});
