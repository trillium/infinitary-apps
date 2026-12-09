import { describe, expect, it } from "vitest";
import { DEFAULT_HATS, hatStyleKeys, hatStyleMap, parseHatStyle, resolveHatKeys } from "./hats";

/** Intent: the hats copy VS Code's Cursorless settings (FORK-25 plan card, FORK-70 review): a grey default hat at penalty 0, the colours on by default at 1, each shape one more. */
describe("the hat style map", () => {
  it("is VS Code's model by default: grey at 0 and five colours at 1", () => {
    expect(hatStyleMap(DEFAULT_HATS)).toEqual({
      default: { penalty: 0 },
      blue: { penalty: 1 },
      green: { penalty: 1 },
      red: { penalty: 1 },
      pink: { penalty: 1 },
      yellow: { penalty: 1 },
    });
  });

  it("adds each enabled shape to grey and to every enabled colour at one more penalty", () => {
    const map = hatStyleMap({
      ...DEFAULT_HATS,
      colors: { ...DEFAULT_HATS.colors, green: false, red: false, pink: false, yellow: false },
      shapes: { ...DEFAULT_HATS.shapes, fox: true },
    });
    expect(map).toEqual({
      default: { penalty: 0 },
      blue: { penalty: 1 },
      "default-fox": { penalty: 1 },
      "blue-fox": { penalty: 2 },
    });
  });
});

describe("hat style names", () => {
  it("take apart into a colour and a shape", () => {
    expect(parseHatStyle("blue-fox")).toEqual({ color: "blue", shape: "fox" });
    expect(parseHatStyle("default")).toEqual({ color: "default", shape: "default" });
    expect(parseHatStyle("navy")).toBeNull();
  });

  it("are typed as capitals: the colour's letter, then the shape's, grey plain being nothing", () => {
    expect(hatStyleKeys("default")).toBe("");
    expect(hatStyleKeys("pink")).toBe("K");
    expect(hatStyleKeys("default-fox")).toBe("F");
    expect(hatStyleKeys("blue-fox")).toBe("BF");
  });
});

describe("typed hat keys", () => {
  const hats = [
    { style: "default", grapheme: "a" },
    { style: "blue", grapheme: "a" },
    { style: "default-fox", grapheme: "a" },
    { style: "blue-fox", grapheme: "a" },
    { style: "pink", grapheme: "b" },
  ];

  it("name a grey hat by its character alone", () => {
    expect(resolveHatKeys("a", hats)).toEqual({ kind: "hat", hat: hats[0] });
  });

  it("name a coloured hat by a capital colour letter and the character", () => {
    expect(resolveHatKeys("Ba", hats)).toEqual({ kind: "hat", hat: hats[1] });
    expect(resolveHatKeys("Kb", hats)).toEqual({ kind: "hat", hat: hats[4] });
  });

  it("name a shaped hat by capital colour and shape letters, colour first", () => {
    expect(resolveHatKeys("Fa", hats)).toEqual({ kind: "hat", hat: hats[2] });
    expect(resolveHatKeys("BFa", hats)).toEqual({ kind: "hat", hat: hats[3] });
  });

  it("wait after a style letter, and refuse a hat nothing wears", () => {
    expect(resolveHatKeys("B", hats)).toEqual({ kind: "more" });
    expect(resolveHatKeys("BF", hats)).toEqual({ kind: "more" });
    expect(resolveHatKeys("Bz", hats)).toEqual({ kind: "none" });
    expect(resolveHatKeys("Q", hats)).toEqual({ kind: "none" });
    expect(resolveHatKeys("Kc", hats)).toEqual({ kind: "none" });
  });
});
