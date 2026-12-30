import { describe, expect, it } from "vitest";
import { fitName } from "./fork_cardMiniMapNames";

/**
 * Intent: the card mini-map's section names stand in 112 px (docs/renderer.md, "The card
 * mini-map"), so a long heading is cut to fit with an ellipsis, in code, and a name that fits is
 * left whole. Widths here are 6 px a character, as a fixed-pitch font draws them.
 */
const width = (text: string) => Array.from(text).length * 6;

describe("a section name on the card mini-map", () => {
  it("stays whole while it fits", () => {
    expect(fitName("Why", 96, width)).toBe("Why");
    expect(fitName("How it was check", 96, width)).toBe("How it was check");
  });

  it("is cut to the longest start that fits with its ellipsis", () => {
    // 96 px hold sixteen characters: fifteen of the name and the ellipsis.
    expect(fitName("How it was checked", 96, width)).toBe("How it was chec…");
    expect(
      width(fitName("What the reviewers asked for last spring", 96, width)),
    ).toBeLessThanOrEqual(96);
  });

  it("drops the space a cut would leave before the ellipsis", () => {
    expect(fitName("Before and after the trim", 48, width)).toBe("Before…");
  });

  it("never splits a character", () => {
    expect(fitName("📦📦📦📦📦📦", 24, width)).toBe("📦📦📦…");
  });

  it("is the ellipsis alone where no character fits", () => {
    expect(fitName("Wide", 6, width)).toBe("…");
  });
});
