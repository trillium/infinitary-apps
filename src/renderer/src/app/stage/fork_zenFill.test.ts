import { describe, expect, it } from "vitest";
import { fills } from "./fork_zenFill";

// FORK-905 part zen-fill: the card overlay's page never takes the window's saved Zen, and a phone layout has no fill.
describe("when Zen fills", () => {
  it("fills for Zen on the window's own page", () => {
    expect(fills(true, false, false)).toBe(true);
  });
  it("does not fill on the card overlay's page", () => {
    expect(fills(true, false, true)).toBe(false);
  });
  it("does not fill in a phone layout", () => {
    expect(fills(true, true, false)).toBe(false);
  });
  it("does not fill with Zen off", () => {
    expect(fills(false, false, false)).toBe(false);
  });
});
