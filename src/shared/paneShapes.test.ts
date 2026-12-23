import { describe, expect, it } from "vitest";
import { DEFAULT_HATS } from "./hats";
import {
  groupShape,
  holderAfterSwap,
  paneOfShape,
  paneStyleMap,
  restyle,
  styleFitsGroup,
} from "./paneShapes";

/**
 * Intent (FORK-1320, approved part pane-shapes): the shapes the groups wear
 * are only ever exchanged, so a swap renames hat styles with no clash, and
 * only the enabled colours with a pane's one shape are its styles.
 */
describe("which shape a group wears", () => {
  it("is plain for the card area and the pane's own shape for a pane, until a pane holds the plain hats", () => {
    expect(groupShape(null, null)).toBe("default");
    expect(groupShape("activity", null)).toBe("fox");
    expect(groupShape("automation", null)).toBe("curve");
    expect(groupShape("inference-use", null)).toBe("bolt");
  });

  it("gives the plain hats to the pane that holds them and its shape to the card area, other panes keeping theirs", () => {
    expect(groupShape("activity", "activity")).toBe("default");
    expect(groupShape(null, "activity")).toBe("fox");
    expect(groupShape("automation", "activity")).toBe("curve");
    expect(groupShape("inference-use", "automation")).toBe("bolt");
    expect(groupShape(null, "automation")).toBe("curve");
  });

  it("swaps back when the same shape is said again", () => {
    expect(holderAfterSwap(null, "activity")).toBe("activity");
    expect(holderAfterSwap("activity", "activity")).toBeNull();
    expect(holderAfterSwap("activity", "automation")).toBe("automation");
  });

  it("finds the pane a spoken shape names", () => {
    expect(paneOfShape("fox")).toBe("activity");
    expect(paneOfShape("eye")).toBeNull();
  });
});

describe("a hat style through a swap", () => {
  it("keeps its colour and changes only its shape", () => {
    expect(restyle("blue", "fox")).toBe("blue-fox");
    expect(restyle("blue-fox", "default")).toBe("blue");
    expect(restyle("default-curve", "bolt")).toBe("default-bolt");
    expect(restyle("not a style", "fox")).toBe("not a style");
  });

  it("fits a group only when its shape matches", () => {
    expect(styleFitsGroup("red-fox", "activity", null)).toBe(true);
    expect(styleFitsGroup("red", "activity", null)).toBe(false);
    expect(styleFitsGroup("red", null, null)).toBe(true);
    expect(styleFitsGroup("red-fox", null, "activity")).toBe(true);
  });
});

describe("the style map of a window whose panes wear shapes", () => {
  it("holds the enabled colours plain and with each pane's shape, and no other shape", () => {
    const map = paneStyleMap({
      ...DEFAULT_HATS,
      shapes: { ...DEFAULT_HATS.shapes, eye: true, frame: true },
    });
    const shapes = new Set(Object.keys(map).map((style) => style.split("-")[1] ?? "plain"));
    expect(shapes).toEqual(new Set(["plain", "fox", "curve", "bolt"]));
    expect(Object.keys(map)).toContain("yellow-fox");
    expect(Object.keys(map)).not.toContain("userColor1");
  });
});
