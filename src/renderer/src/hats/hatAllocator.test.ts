import {
  type CursorlessEngineSettings,
  DEFAULT_CURSORLESS_ENGINE,
  type HatStabilityName,
} from "@shared/cursorlessEngine";
import { DEFAULT_HATS, type HatsSettings } from "@shared/hats";
import { afterEach, describe, expect, it } from "vitest";
import type { TokenHat } from "../cursorless/lib-common/index";
import { allocateOver, configureEngine, editorsOver, forgetHats } from "./hatAllocator";
import type { HatLine } from "./hatTargets";

/** Read-only lines as the scan makes them; `owner` stands for the box the line's slots belong to. */
function linesOf(texts: string[], owners: object[] = texts.map(() => ({}))): HatLine[] {
  return texts.map((text, at) => ({
    text,
    owner: owners[at] as object,
    ownerText: text,
    ownerBase: 0,
    segments: [],
    field: null,
    inFrame: null,
    fontPx: 16,
    shown: { from: 0, to: text.length },
    top: at * 20,
    left: 0,
    yShift: 0,
  }));
}

function describeHats(hats: readonly TokenHat[]) {
  return hats.map((hat) => `${hat.token.text}: ${hat.hatStyle} ${hat.grapheme}`);
}

function allocate(lines: string[], settings = DEFAULT_HATS) {
  forgetHats();
  return describeHats(allocateOver(linesOf(lines), settings, { x: 0, y: 0 }));
}

/** Intent: hats match what a person sees in VS Code (FORK-25 plan card; FORK-70 review): the engine's allocator gives the word nearest the cursor the grey default hat. */
describe("the hat allocator, through the window adapter", () => {
  it("gives the grey hat to the word nearest the cursor, over a letter after its first, as Cursorless does", () => {
    expect(allocate(["bat bar"])).toEqual(["bat: default a", "bar: default r"]);
  });

  it("moves to a coloured hat once the grey one over a letter is taken", () => {
    expect(allocate(["aa aa"])).toEqual(["aa: default a", "aa: blue a"]);
  });

  it("gives plain colours before shaped ones when shapes are on", () => {
    const hats = allocate(
      Array.from({ length: 8 }, () => "a"),
      {
        ...DEFAULT_HATS,
        shapes: { ...DEFAULT_HATS.shapes, fox: true },
      },
    );
    expect(hats.slice(0, 6).map((hat) => hat.split(": ")[1])).toEqual([
      "default a",
      "blue a",
      "green a",
      "red a",
      "pink a",
      "yellow a",
    ]);
    expect(hats[6]).toBe("a: default-fox a");
  });

  it("keeps each word's hat when the view scrolls by a line", () => {
    forgetHats();
    const owners: [object, object, object] = [{}, {}, {}];
    const first = allocateOver(
      linesOf(["alpha beta", "gamma delta", "omega sigma"], owners),
      DEFAULT_HATS,
      { x: 0, y: 0 },
    );
    const scrolled = allocateOver(
      linesOf(["gamma delta", "omega sigma", "theta kappa"], [owners[1], owners[2], {}]),
      DEFAULT_HATS,
      { x: 0, y: 0 },
    );
    const hatOf = (hats: readonly TokenHat[], word: string) =>
      describeHats(hats).find((hat) => hat.startsWith(`${word}:`));
    for (const word of ["gamma", "delta", "omega", "sigma"])
      expect(hatOf(scrolled, word), word).toBe(hatOf(first, word));
  });
});

/** Intent: hats match what a person sees in VS Code (FORK-25 plan card; review of the hat engine): a word keeps its hat when text above it is edited. */
describe("hats while the text above them is edited", () => {
  /** One text node holding `text`, as the scan reads it: a line for each of its lines. */
  function nodeLines(owner: { data: string }): HatLine[] {
    let base = 0;
    return owner.data.split("\n").map((text, at) => {
      const line = linesOf([text], [owner])[0] as HatLine;
      line.ownerText = owner.data;
      line.ownerBase = base;
      line.top = at * 20;
      base += text.length + 1;
      return line;
    });
  }

  it("leaves the hats of the lines after an edited line where they were, even when the cursor has since moved nearer another word", () => {
    forgetHats();
    const owner = { data: "aa\naa\naa" };
    const byLine = (hats: readonly TokenHat[]) =>
      hats
        .filter((hat) => hat.token.text === "aa")
        .map((hat) => `${hat.token.range.start.line}: ${hat.hatStyle}`)
        .sort();
    const first = byLine(allocateOver(nodeLines(owner), DEFAULT_HATS, { x: 0, y: 0 }));
    expect(first).toEqual(["0: default", "1: blue", "2: green"]);
    owner.data = "aa xx\naa\naa";
    const edited = byLine(allocateOver(nodeLines(owner), DEFAULT_HATS, { x: 0, y: 40 }));
    expect(edited).toEqual(first);
  });

  it("holds the next line's hat when a whole line above it is deleted, though a better hat has come free", () => {
    forgetHats();
    const gone = { data: "aa" };
    const text = { data: "aa\nxx\naa" };
    const hatsOf = (owners: { data: string }[], skip: number) =>
      allocateOver(owners.flatMap(nodeLines), DEFAULT_HATS, { x: 0, y: 0 })
        .filter((hat) => hat.token.text === "aa" && hat.token.range.start.line >= skip)
        .map((hat) => `${hat.token.range.start.line - skip}:${hat.hatStyle}`)
        .sort();
    expect(hatsOf([gone, text], 1)).toEqual(["0:blue", "2:green"]);
    text.data = "aa\naa";
    expect(hatsOf([text], 0)).toEqual(["0:blue", "1:green"]);
  });

  it("holds the next line's hat when Enter opens a blank line before it, though a better hat has come free", () => {
    forgetHats();
    const gone = { data: "aa" };
    const text = { data: "aa\naa\naa" };
    const hatsOf = (owners: { data: string }[], skip: number) =>
      allocateOver(owners.flatMap(nodeLines), DEFAULT_HATS, { x: 0, y: 0 })
        .filter((hat) => hat.token.range.start.line >= skip)
        .map((hat) => `${hat.token.range.start.line - skip}:${hat.hatStyle}`)
        .sort();
    expect(hatsOf([gone, text], 1)).toEqual(["0:blue", "1:green", "2:red"]);
    text.data = "aa\n\naa\naa";
    expect(hatsOf([text], 0)).toEqual(["0:blue", "2:green", "3:red"]);
  });
});

/** Intent: hats match VS Code (FORK-70 review): lodash's deburr folds only Latin-1 and Latin Extended-A, so a Vietnamese letter stays unknown and bare. */
describe("the letters a hat can sit over", () => {
  it("folds accented Latin letters to their base and leaves Vietnamese dotted and horned letters unknown", () => {
    expect(allocate(["xé"])).toEqual(["xé: default e"]);
    expect(allocate(["xŋ"])).toEqual(["xŋ: default n"]);
    expect(allocate(["ạơư"])).toEqual(["ạơư: default [unk]"]);
  });
});

/**
 * Intent: hats match VS Code (FORK-25 plan; the task's `hats-match-vscode` proof). Each expected list is written down from
 * Cursorless's hat-assignment page (cursorless.org, "Hat assignment") and its penalty table, never read back from the allocator:
 * a gray dot costs 0, a colored dot 1, the nearest token picks first, and a token avoids its first letter unless that costs a
 * cheaper hat. Words of two letters make each choice forced.
 */
describe("hats written down from Cursorless's documented rules", () => {
  it("puts a lone word's gray hat over its second letter, not its first", () => {
    expect(allocate(["ab"])).toEqual(["ab: default b"]);
  });

  it("takes the free gray hat over the first letter before paying for a colored hat", () => {
    expect(allocate(["ab ab"])).toEqual(["ab: default b", "ab: default a"]);
  });

  it("then hands out colored dots in VS Code's color order, each over the second letter", () => {
    expect(allocate(["ab ab ab ab ab ab ab"])).toEqual([
      "ab: default b",
      "ab: default a",
      "ab: blue b",
      "ab: green b",
      "ab: red b",
      "ab: pink b",
      "ab: yellow b",
    ]);
  });

  it("gives the best hat to the word nearest the cursor, which is the nearer line", () => {
    forgetHats();
    const hats = allocateOver(linesOf(["ab", "ab"]), DEFAULT_HATS, { x: 0, y: 20 });
    const byLine = Object.fromEntries(
      hats.map((hat) => [hat.token.range.start.line, `${hat.hatStyle} ${hat.grapheme}`]),
    );
    expect(byLine).toEqual({ 0: "default a", 1: "default b" });
  });

  /** Intent (FORK-61 review, FORK-25 part code-scopes): a block of code ranks by distance down the window beside its prose, down the window's text. */
  it("gives a block of code near the cursor a hat before far prose, when the window has more words than hats", () => {
    forgetHats();
    const block = {};
    const lines = linesOf(Array.from({ length: 8 }, () => "a"));
    const last = lines[7];
    if (last) last.code = { block, language: "typescript" };
    // Six hats take a letter; the cursor sits on the last prose line, the code line is one line away, and the two farthest prose lines stay bare.
    const hats = allocateOver(lines, DEFAULT_HATS, { x: 0, y: 120 });
    const hatted = hats
      .map((hat) =>
        hat.token.editor.id.startsWith("code") ? "code" : `page ${hat.token.range.start.line}`,
      )
      .sort();
    expect(hatted).toEqual(["code", "page 2", "page 3", "page 4", "page 5", "page 6"]);
  });

  /** Intent (FORK-61 review): the cursor stays on the window's own text, so a card's code that the focus is nearest to is never where a command with no hat runs. */
  it("keeps the cursor on the window's own text when a card's code is the nearest line", () => {
    forgetHats();
    const lines = linesOf(["prose words", "const a = 1;"]);
    const card = lines[1];
    if (card) {
      card.code = { block: {}, language: "typescript" };
      card.inFrame = { frame: 1 } as unknown as HatLine["inFrame"];
    }
    const editors = editorsOver(lines, { x: 0, y: 20 });
    expect(editors.nearest).toBe(editors.page);
  });
});

/**
 * Intent: word separators and hat stability are settings, so hats can match VS Code (the captain's answer on the
 * Cursorless hats card, Dec 17). Each expected hat is written down from VS Code's own words for the two settings
 * (`cursorless.wordSeparators`, `cursorless.experimental.hatStability`): a separator keeps an identifier one word,
 * greedy "always put[s] the best hats near the cursor", balanced moves a hat "only to avoid having colored shapes near
 * the cursor", and stable "only to ensure that the tokens near the cursor have a hat at all".
 */
describe("Settings' word separators and hat stability", () => {
  afterEach(() => configureEngine(DEFAULT_CURSORLESS_ENGINE));

  function engine(change: Partial<CursorlessEngineSettings>): void {
    configureEngine({ ...DEFAULT_CURSORLESS_ENGINE, ...change });
  }

  /** The words that wear a hat over `text`. */
  function hatWords(text: string): string[] {
    return allocate([text])
      .map((hat) => hat.slice(0, hat.indexOf(": ")))
      .sort();
  }

  it("splits a hyphenated identifier at VS Code's default, and keeps it one word under one hat once - is a separator", () => {
    expect(hatWords("alpha-beta")).toEqual(["-", "alpha", "beta"]);
    engine({ wordSeparators: ["_", "-"] });
    expect(hatWords("alpha-beta")).toEqual(["alpha-beta"]);
  });

  it("splits a snake_case identifier once _ is no longer a separator", () => {
    expect(hatWords("gamma_delta")).toEqual(["gamma_delta"]);
    engine({ wordSeparators: ["-"] });
    expect(hatWords("gamma_delta")).toEqual(["_", "delta", "gamma"]);
  });

  /**
   * The hat style of the last of `count` one-letter lines, after the cursor moves to it from the first:
   * the first placement gives it the worst hat, and the second asks whether to move a better one to it.
   */
  function lastHatAfterMove(
    stability: HatStabilityName,
    count: number,
    settings: HatsSettings = DEFAULT_HATS,
  ): string {
    engine({ hatStability: stability });
    forgetHats();
    const owners = Array.from({ length: count }, () => ({}));
    const lines = owners.map(() => "a");
    const first = allocateOver(linesOf(lines, owners), settings, { x: 0, y: 0 });
    const moved = allocateOver(linesOf(lines, owners), settings, { x: 0, y: (count - 1) * 20 });
    const last = (hats: readonly TokenHat[]) =>
      hats.find((hat) => hat.token.range.start.line === count - 1)?.hatStyle;
    expect(last(first), "the last line's first hat").not.toBe("default");
    return last(moved) ?? "none";
  }

  it("moves the gray hat to the word the cursor moves to when greedy, and leaves a colored dot where it is when balanced or stable", () => {
    // Three one-letter lines, with the cursor on the first: gray, blue, then green over the last.
    expect(lastHatAfterMove("greedy", 3)).toBe("default");
    expect(lastHatAfterMove("balanced", 3)).toBe("green");
    expect(lastHatAfterMove("stable", 3)).toBe("green");
  });

  it("moves a colored shape off the word the cursor moves to when balanced, and leaves it there when stable", () => {
    // Eight one-letter lines with the fox on: six plain hats, then two foxes, the last over the last line.
    const fox = { ...DEFAULT_HATS, shapes: { ...DEFAULT_HATS.shapes, fox: true } };
    const plain = ["default", "blue", "green", "red", "pink", "yellow"];
    expect(plain).toContain(lastHatAfterMove("balanced", 8, fox));
    expect(lastHatAfterMove("stable", 8, fox)).toBe("blue-fox");
  });
});
