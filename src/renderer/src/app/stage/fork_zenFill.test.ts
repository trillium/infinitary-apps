import { CARD_OVERLAY_ATTRIBUTE } from "@shared/cardOverlay";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fills } from "./fork_zenFill";

// FORK-905 part zen-fill: the card overlay's page never takes the window's saved Zen, and a phone layout has no fill.
function pageMarked(marks: readonly string[]) {
  vi.stubGlobal("document", {
    documentElement: { hasAttribute: (name: string) => marks.includes(name) },
  });
}

describe("when Zen fills", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("fills for Zen on the window's own page", () => {
    pageMarked([]);
    expect(fills(true, false)).toBe(true);
  });
  it("does not fill on the card overlay's page, though the window's saved Zen is on", () => {
    pageMarked([CARD_OVERLAY_ATTRIBUTE]);
    expect(fills(true, false)).toBe(false);
  });
  it("does not fill in a phone layout", () => {
    pageMarked([]);
    expect(fills(true, true)).toBe(false);
  });
  it("does not fill with Zen off", () => {
    pageMarked([]);
    expect(fills(false, false)).toBe(false);
  });
});
