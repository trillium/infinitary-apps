import { describe, expect, it } from "vitest";
import {
  DEFAULT_HATS,
  hatBox,
  hatKeyOf,
  hatLift,
  hatLineHeight,
  hatSize,
  hatStyleKeys,
  hatStyleMap,
  hatsSettingsSchema,
  parseHatStyle,
  resolveHatKeys,
  wearsShapes,
} from "./hats";
import { hatsLines } from "./hatsActions";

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

/** Intent: hat size and height copy VS Code's hatSizeAdjustment and hatVerticalOffset, in percent (FORK-25 plan card); the sizes are worked out by hand. */
describe("hat size and height", () => {
  it("shrinks and grows a 10 px hat by the percent, so smaller really is smaller at ordinary text sizes", () => {
    expect(hatSize(10, 0)).toBe(10);
    expect(hatSize(10, -50)).toBe(5);
    expect(hatSize(10, 50)).toBe(15);
    expect(hatSize(6.3, -50)).toBeLessThan(hatSize(6.3, 0));
  });

  it("never draws a hat smaller than 2 px", () => {
    expect(hatSize(10, -99)).toBe(2);
  });

  it("raises a hat by a percent of the font size, and lowers it when negative", () => {
    expect(hatLift(16, 0)).toBe(0);
    expect(hatLift(16, 50)).toBe(8);
    expect(hatLift(16, -25)).toBe(-4);
  });
});

/**
 * Intent: the captain's ask for a line height toggle "to make it so that the hats sit outside of
 * the text". A hat sits on the top edge of its word's text box, so the space between two lines'
 * boxes must hold the whole hat. Fixture: 1.27, the text box of Space Grotesk, the app's own face,
 * as the window measures it; the line heights are worked out by hand from it.
 */
describe("the line height for hats", () => {
  const SPACE_GROTESK = 1.27;

  // FORK-1320: room for a shaped hat, 12 px wide and 8.4 px tall over a plain dot's lift of
  // 0.3 of 4.95 px, in ems of the smallest text (11 px): (8.4 + 1.485) / 11 = 0.8986.
  const SHAPED_ROOM = 0.8986;

  it("holds a shaped hat, a bigger one and a raised one", () => {
    expect(hatLineHeight(SPACE_GROTESK, DEFAULT_HATS, true)).toBeCloseTo(
      SPACE_GROTESK + SHAPED_ROOM + 0.1,
    );
    expect(
      hatLineHeight(SPACE_GROTESK, { sizeAdjustment: 100, verticalOffset: 0 }, true),
    ).toBeCloseTo(SPACE_GROTESK + 0.9 + 0.1);
    expect(
      hatLineHeight(SPACE_GROTESK, { sizeAdjustment: 0, verticalOffset: 20 }, true),
    ).toBeCloseTo(SPACE_GROTESK + SHAPED_ROOM + 0.2 + 0.1);
  });

  /** Intent (FORK-1320 review): with no shape in use the lines keep the spacing they had before shapes, 0.45 em of hat plus the gap. */
  it("keeps the old spacing while no hat wears a shape", () => {
    expect(hatLineHeight(SPACE_GROTESK, DEFAULT_HATS, false)).toBeCloseTo(
      SPACE_GROTESK + 0.45 + 0.1,
    );
    expect(wearsShapes(DEFAULT_HATS, false)).toBe(false);
    expect(wearsShapes(DEFAULT_HATS, true)).toBe(true);
    expect(wearsShapes({ shapes: { ...DEFAULT_HATS.shapes, fox: true } }, false)).toBe(true);
  });

  it("keeps a shaped hat's room for a smaller or lowered hat, so lines never draw closer and a swap moves none", () => {
    expect(
      hatLineHeight(SPACE_GROTESK, { sizeAdjustment: -50, verticalOffset: 0 }, true),
    ).toBeCloseTo(SPACE_GROTESK + SHAPED_ROOM + 0.1);
    expect(
      hatLineHeight(SPACE_GROTESK, { sizeAdjustment: 0, verticalOffset: -30 }, true),
    ).toBeCloseTo(SPACE_GROTESK + SHAPED_ROOM + 0.1);
  });

  it("leaves more room between two lines' text than the overlay's hat takes, at every text size", () => {
    for (const fontPx of [11, 12.5, 14, 16, 20, 28, 44])
      for (const [sizeAdjustment, verticalOffset] of [
        [0, 0],
        [300, 0],
        [-90, 0],
        [0, 100],
        [50, 25],
      ] as const) {
        const leading =
          (hatLineHeight(SPACE_GROTESK, { sizeAdjustment, verticalOffset }, true) - SPACE_GROTESK) *
          fontPx;
        // The shaped hat is the tallest a hat gets; its top sits this far above its word's text box.
        const hat = 100 - hatBox(fontPx, { sizeAdjustment, verticalOffset }, true, 0, 100).top;
        expect(
          leading,
          `${fontPx}px, size ${sizeAdjustment}, height ${verticalOffset}`,
        ).toBeGreaterThan(hat);
      }
  });
});

const press = (over: Partial<Parameters<typeof hatKeyOf>[0]>) => ({
  key: "a",
  code: "KeyA",
  meta: false,
  ctrl: false,
  alt: false,
  shift: false,
  ...over,
});

/** Intent: letters work on every layout (docs/keyboard.md, "a letter is the physical key's on a layout without Latin letters"), and a character typed with Option or AltGr can be named. */
describe("the key a press is in hat mode", () => {
  it("is the typed Latin letter or the physical key's on a Cyrillic layout, capital under Shift", () => {
    expect(hatKeyOf(press({}))).toEqual({ kind: "char", char: "a" });
    expect(hatKeyOf(press({ key: "ф", code: "KeyA" }))).toEqual({ kind: "char", char: "a" });
    expect(hatKeyOf(press({ key: "Ф", code: "KeyA", shift: true }))).toEqual({
      kind: "char",
      char: "A",
    });
  });

  it("names an action by the physical letter under ⌃, on any layout", () => {
    expect(hatKeyOf(press({ key: "c", code: "KeyC", ctrl: true }))).toEqual({
      kind: "action",
      letter: "c",
    });
    expect(hatKeyOf(press({ key: "с", code: "KeyC", ctrl: true }))).toEqual({
      kind: "action",
      letter: "c",
    });
  });

  it("takes a symbol typed with Option or AltGr as that character, and ignores the rest", () => {
    expect(hatKeyOf(press({ key: "@", code: "KeyQ", ctrl: true, alt: true }))).toEqual({
      kind: "char",
      char: "@",
    });
    expect(hatKeyOf(press({ key: "[", code: "Digit8", alt: true }))).toEqual({
      kind: "char",
      char: "[",
    });
    expect(hatKeyOf(press({ alt: true }))).toBeNull();
    expect(hatKeyOf(press({ meta: true }))).toBeNull();
    expect(hatKeyOf(press({ key: "Dead", code: "Quote" }))).toBeNull();
  });
});

/** Intent: FORK-860 part 1 and the captain's choice to save the type-at-cursor switch as a row of its own: the hats row stays as older builds read it, and the first mate switches it through its own line. */
describe("the type-at-cursor switch's catalog line", () => {
  const line = hatsLines["hats-type-at-cursor"];

  it("leaves the hats row without the switch, so an older build reads it as before", () => {
    expect(hatsSettingsSchema.safeParse({ ...DEFAULT_HATS, typeAtCursor: false }).success).toBe(
      false,
    );
    expect(Object.keys(hatsLines.hats.value.parse({ enabled: false }))).toEqual(["enabled"]);
  });

  it("sends the switch alone to its own request and reads the saved boolean back", () => {
    expect(line.change).toBe("inf:settings:type-at-cursor:set");
    expect(line.toRequest({ on: false })).toEqual([false]);
    expect(line.toRequest({ on: true })).toEqual([true]);
    expect(line.readValue(false)).toEqual({ on: false });
    expect(line.readValue(true)).toEqual({ on: true });
  });

  it("names what changed and undoes to the value before", () => {
    expect(line.done({ on: false })).toBe("type at the cursor in input boxes off");
    expect(line.done({ on: true })).toBe("type at the cursor in input boxes on");
    expect(line.reverse?.({ on: false }, { on: true })).toEqual({ on: true });
  });
});
