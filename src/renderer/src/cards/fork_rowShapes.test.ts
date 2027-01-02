import { describe, expect, it } from "vitest";
import { wrapped } from "./fork_rowShapes";

/**
 * Intent: the captain's "it should have the ability to know the shape of it, even if it's not ready
 * yet" (docs/renderer.md, "The card mini-map"). The lines a round's words will wrap to are told from
 * the words alone; tests/browser/fork_card-mini-map-shape.test.tsx holds them against drawn rounds.
 */
describe("the lines words wrap to", () => {
  /** 10 px to a letter, so a 200 px room takes 20 letters and a wrapped line 17. */
  const face = { size: 20, leading: 30, letter: 0.5 };

  it("counts a short line whole and a long one by the room it has, its last line what is left", () => {
    expect(wrapped("Trim the export", face, 200)).toEqual([150]);
    expect(wrapped("x".repeat(40), face, 200)).toEqual([170, 170, 60]);
  });

  it("keeps the line breaks the words hold, an empty line among them", () => {
    expect(wrapped("Trim it\n\nDone", face, 200)).toEqual([70, 0, 40]);
  });

  it("counts a Chinese letter as wide as it is tall", () => {
    expect(wrapped("导出季度报告", face, 200)).toEqual([120]);
  });
});
