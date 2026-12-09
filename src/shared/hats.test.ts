import { describe, expect, it } from "vitest";
import {
  allocateHats,
  DEFAULT_HATS,
  enabledHatStyles,
  type HatAnchor,
  hatStyleKeys,
  hatTokens,
  resolveHatKeys,
} from "./hats";

/** Intent: the hats copy VS Code's Cursorless settings (FORK-25 plan card), whose defaults show five colours and no shapes. */
describe("the hat styles the settings leave on", () => {
  it("are VS Code's five colours with the plain shape by default", () => {
    expect(enabledHatStyles(DEFAULT_HATS).map((style) => style.name)).toEqual([
      "blue",
      "green",
      "red",
      "pink",
      "yellow",
    ]);
  });

  it("add a shape's styles after each colour's plain one, at one more penalty", () => {
    const styles = enabledHatStyles({
      ...DEFAULT_HATS,
      colors: { ...DEFAULT_HATS.colors, green: false, red: false, pink: false, yellow: false },
      shapes: { ...DEFAULT_HATS.shapes, fox: true },
    });
    expect(styles.map((style) => [style.name, style.penalty])).toEqual([
      ["blue", 1],
      ["blue-fox", 2],
    ]);
  });
});

describe("hat tokens", () => {
  it("split words, digits with underscores, and each mark of punctuation", () => {
    const text = "take_air, 42 now";
    expect(hatTokens(text).map(({ start, end }) => text.slice(start, end))).toEqual([
      "take_air",
      ",",
      "42",
      "now",
    ]);
  });
});

function anchor(id: string, x: number, word: string): HatAnchor {
  return {
    id,
    x,
    y: 0,
    chars: [...word].map((char, at) => ({ char, x: x + at * 8, y: 0 })),
  };
}

describe("allocating hats", () => {
  const styles = enabledHatStyles(DEFAULT_HATS);

  it("gives the word nearest the person the cheapest hat over its first letter", () => {
    const [near] = allocateHats([anchor("far", 500, "air"), anchor("near", 10, "bat")], styles, {
      x: 0,
      y: 0,
    });
    expect(near).toMatchObject({ style: { name: "blue" }, char: "b" });
    expect(near?.anchor.id).toBe("near");
  });

  it("names two words with the same first letter by different colours, never one hat twice", () => {
    const hats = allocateHats([anchor("a", 0, "air"), anchor("b", 100, "arm")], styles, {
      x: 0,
      y: 0,
    });
    expect(hats.map((hat) => `${hat.style.name} ${hat.char}`)).toEqual(["blue a", "green a"]);
  });

  it("moves to a later letter before it pays for a dearer style", () => {
    const only = enabledHatStyles({
      ...DEFAULT_HATS,
      colors: { ...DEFAULT_HATS.colors, green: false, red: false, pink: false, yellow: false },
    });
    const hats = allocateHats([anchor("a", 0, "air"), anchor("b", 100, "arm")], only, {
      x: 0,
      y: 0,
    });
    expect(hats.map((hat) => `${hat.style.name} ${hat.char}`)).toEqual(["blue a", "blue r"]);
  });
});

describe("typed hat keys", () => {
  const styles = enabledHatStyles({
    ...DEFAULT_HATS,
    shapes: { ...DEFAULT_HATS.shapes, fox: true },
  });
  const hats = allocateHats(
    Array.from({ length: 6 }, (_, at) => anchor(`w${at}`, at * 40, "air")),
    styles,
    { x: 0, y: 0 },
  );

  it("name a plain hat by its colour's letter and its character", () => {
    const found = resolveHatKeys("ba", hats);
    expect(found.kind === "hat" && found.allocation.style.name).toBe("blue");
  });

  it("name a shaped hat with the shape's letter in capitals between them", () => {
    const fox = hats.find((hat) => hat.style.name === "blue-fox");
    if (!fox) throw new Error("no blue-fox hat was allocated");
    expect(hatStyleKeys(fox.style)).toBe("bF");
    const found = resolveHatKeys("bFa", hats);
    expect(found.kind === "hat" && found.allocation.style.name).toBe("blue-fox");
  });

  it("wait after a colour, and refuse a colour no key names", () => {
    expect(resolveHatKeys("b", hats)).toEqual({ kind: "more" });
    expect(resolveHatKeys("q", hats)).toEqual({ kind: "none" });
    expect(resolveHatKeys("bz", hats)).toEqual({ kind: "none" });
  });
});
