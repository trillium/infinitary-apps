// Intent: FORK-99 part glimmervoid-layout-core - "Budget text in a mono face at
// 0.6 em per character, two for an East Asian wide character, at 14px titles and
// 12.5px lines."
import { describe, expect, it } from "vitest";
import { cellsOfText, cellsThatFit, lineWidthOf, titleWidthOf } from "./textBudget.ts";

describe("the mono text budget", () => {
  it("counts a Latin character as one cell and an East Asian wide character as two", () => {
    expect(cellsOfText("Agent")).toBe(5);
    expect(cellsOfText("写入")).toBe(4);
    expect(cellsOfText("한글")).toBe(4);
    expect(cellsOfText("ＡＢ")).toBe(4);
    expect(cellsOfText("a写b")).toBe(4);
  });

  it("is 8.4px a cell for a 14px title and 7.5px a cell for a 12.5px line", () => {
    expect(titleWidthOf("abcde")).toBeCloseTo(42, 6);
    expect(lineWidthOf("abcde")).toBeCloseTo(37.5, 6);
    expect(lineWidthOf("写入")).toBeCloseTo(30, 6);
  });

  it("fits 23 title cells and 26 line cells in the 196px inside a 220px box", () => {
    expect(cellsThatFit(196, titleWidthOf("a"))).toBe(23);
    expect(cellsThatFit(196, lineWidthOf("a"))).toBe(26);
  });

  it("keeps a cell that binary rounding would lose", () => {
    // 512.4 / 8.4 evaluates to 60.99999999999999, which floors to 60 without the epsilon.
    expect(cellsThatFit(512.4, 8.4)).toBe(61);
    expect(cellsThatFit(1, 7.5)).toBe(1);
  });
});
