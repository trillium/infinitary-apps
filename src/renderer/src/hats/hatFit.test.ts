import { DEFAULT_HATS } from "@shared/hats";
import { describe, expect, it } from "vitest";
import type { PlacedHat } from "./hatAllocator";
import { fitHats, type TextBox } from "./hatFit";

const VIEW = { width: 400, height: 400 };
const FLOATING = {} as Element;

/** A hat on a word whose own text starts just below it, at (8, 66). */
const hat = {
  id: "h",
  style: "default",
  x: 8,
  y: 66,
  fontPx: 14,
  line: null,
} as unknown as PlacedHat;

const ownLine: TextBox = {
  line: null,
  layer: null,
  box: { left: 0, top: 66, right: 60, bottom: 82 },
};

/** A line of text 50 to 66.5 px down: it reaches the hat but does not hold the point just below the hat's anchor. */
function lineAbove(layer: Element | null): TextBox {
  return { line: null, layer, box: { left: 0, top: 50, right: 60, bottom: 66.5 } };
}

/**
 * Intent (FORK-1374, docs/hats.md "Pane shapes"): a hat goes bare over the line above it in its own flow,
 * but a floating box such as the annotate offer is another layer and does not send it bare.
 */
describe("the fit pass and floating layers", () => {
  it("sends a hat bare over text of its own layer above it", () => {
    expect(fitHats([hat], DEFAULT_HATS, VIEW, [ownLine, lineAbove(null)]).bare.has("h")).toBe(true);
  });

  it("keeps a hat under a floating box's text", () => {
    expect(fitHats([hat], DEFAULT_HATS, VIEW, [ownLine, lineAbove(FLOATING)]).bare.has("h")).toBe(
      false,
    );
  });
});
