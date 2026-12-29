import { type CursorlessEngineSettings, DEFAULT_CURSORLESS_ENGINE } from "@shared/cursorlessEngine";
import { DEFAULT_HATS, type HatsSettings } from "@shared/hats";
import { afterEach, describe, expect, it } from "vitest";
import type { TokenHat } from "../cursorless/lib-common/index";
import { allocateOver, configureEngine, editorsOver, forgetHats } from "./hatAllocator";
import type { HatLine } from "./hatTargets";
import type { WindowEditor } from "./windowEditor";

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
  }));
}

/**
 * VS Code's own default stability, under which a word keeps a hat that is not
 * much worse than the best one free; the tests of a word keeping its hat through
 * an edit use it, since greedy, this window's default, gives the best hat to the
 * word nearest the cursor.
 */
const BALANCED: HatsSettings = { ...DEFAULT_HATS, stability: "balanced" };

/** Puts the lines at `at` on one card's page, as its bridge reads them. */
function inCard(lines: HatLine[], at: number[]): void {
  const frame = {};
  for (const index of at) {
    const line = lines[index];
    if (line)
      line.inFrame = {
        frame,
        seq: 1,
        index,
        scale: 1,
        writable: 0,
      } as unknown as HatLine["inFrame"];
  }
}

/** The line of `lines` a hat's word is on, whichever editor holds it. */
function lineIn(lines: readonly HatLine[], hat: TokenHat): number {
  const editor = hat.token.editor as WindowEditor;
  return lines.indexOf(editor.lines[hat.token.range.start.line] as HatLine);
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

/** Intent: hats match what a person sees in VS Code (FORK-25 plan card; review of the hat engine): a word keeps its hat when text above it is edited, under VS Code's balanced stability. */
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
    const first = byLine(allocateOver(nodeLines(owner), BALANCED, { x: 0, y: 0 }));
    expect(first).toEqual(["0: default", "1: blue", "2: green"]);
    owner.data = "aa xx\naa\naa";
    const edited = byLine(allocateOver(nodeLines(owner), BALANCED, { x: 0, y: 40 }));
    expect(edited).toEqual(first);
  });

  it("holds the next line's hat when a whole line above it is deleted, though a better hat has come free", () => {
    forgetHats();
    const gone = { data: "aa" };
    const text = { data: "aa\nxx\naa" };
    const hatsOf = (owners: { data: string }[], skip: number) =>
      allocateOver(owners.flatMap(nodeLines), BALANCED, { x: 0, y: 0 })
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
      allocateOver(owners.flatMap(nodeLines), BALANCED, { x: 0, y: 0 })
        .filter((hat) => hat.token.range.start.line >= skip)
        .map((hat) => `${hat.token.range.start.line - skip}:${hat.hatStyle}`)
        .sort();
    expect(hatsOf([gone, text], 1)).toEqual(["0:blue", "1:green", "2:red"]);
    text.data = "aa\n\naa\naa";
    expect(hatsOf([text], 0)).toEqual(["0:blue", "2:green", "3:red"]);
  });

  /** Intent (FORK-959): offsets count through the page's text, so the next line's word lands where the shorter line's lost word was. */
  it("holds the next line's hat when the line above it loses the word whose place that hat moves to", () => {
    forgetHats();
    const above = { data: "aa aa" };
    const below = { data: "aa" };
    const hatsNow = () =>
      allocateOver([above, below].flatMap(nodeLines), DEFAULT_HATS, { x: 0, y: 0 })
        .map(
          ({ token: { range }, hatStyle }) =>
            `${range.start.line}:${range.start.character} ${hatStyle}`,
        )
        .sort();
    expect(hatsNow()).toEqual(["0:0 default", "0:3 blue", "1:0 green"]);
    above.data = "aa";
    expect(hatsNow()).toEqual(["0:0 default", "1:0 green"]);
  });
});

/**
 * Intent: the window's words keep the hats they wore before a layer such as
 * command search covered them, as an editor's words keep theirs under VS
 * Code's command palette (docs/hats.md, "Allocation"; found by the Cursorless
 * panel hats journey). Under balanced stability a word keeps a coloured hat
 * while the cursor moves nearer it, so handing out hats afresh when the layer
 * closes would give that word the grey one instead.
 */
describe("hats of words a layer covered for a moment", () => {
  it("gives each word back the hat it wore when the layer over it closes", () => {
    forgetHats();
    const owners: [object, object] = [{}, {}];
    const page = () => linesOf(["aa", "aa"], owners);
    const byLine = (hats: readonly TokenHat[]) =>
      hats.map((hat) => `${hat.token.range.start.line}: ${hat.hatStyle}`).sort();
    const worn = byLine(allocateOver(page(), BALANCED, { x: 0, y: 0 }));
    expect(worn).toEqual(["0: default", "1: blue"]);
    expect(byLine(allocateOver(page(), BALANCED, { x: 0, y: 20 }))).toEqual(worn);
    // The layer's own words are all a scan reads while it covers the page, and they take the grey hat.
    expect(byLine(allocateOver(linesOf(["aa"]), BALANCED, { x: 0, y: 0 }))).toEqual(["0: default"]);
    expect(byLine(allocateOver(page(), BALANCED, { x: 0, y: 20 }))).toEqual(worn);
  });

  // The window draws its own words' hats before a card's page answers its read, so they come back first.
  it("keeps a card word's hat, by default, when the window's words come back first and want it", () => {
    forgetHats();
    const card = {};
    const window = {};
    const both = () => linesOf(["yx", "x"], [card, window]);
    const worn = describeHats(allocateOver(both(), DEFAULT_HATS, { x: 0, y: 0 }));
    expect(worn).toEqual(["yx: default x", "x: blue x"]);
    allocateOver(linesOf(["q"]), DEFAULT_HATS, { x: 0, y: 0 });
    allocateOver(linesOf(["x"], [window]), DEFAULT_HATS, { x: 0, y: 0 }, true);
    expect(describeHats(allocateOver(both(), DEFAULT_HATS, { x: 0, y: 0 }))).toEqual(worn);
  });
});

/**
 * Intent (FORK-909, the captain: "we will need to recalculate hats based on cursor position ... I like greedy
 * hat reallocation in cursorless"): with greedy stability, Settings' default, the words nearest the cursor
 * take the best hats again whenever the cursor moves; VS Code's balanced keeps a hat nearly as good. The
 * expected hats follow Cursorless's documented rules: a gray dot costs 0, a colored one 1, greedy always
 * takes the cheapest hat free, and balanced counts the two as one.
 */
describe("hats as the cursor moves", () => {
  const nearest = (settings: HatsSettings) => {
    forgetHats();
    const lines = linesOf(["aa", "aa", "aa"]);
    allocateOver(lines, settings, { x: 0, y: 0 });
    const moved = allocateOver(lines, settings, { x: 0, y: 40 });
    return moved.filter((hat) => hat.token.range.start.line === 2).map((hat) => hat.hatStyle);
  };

  it("gives the gray hat to the word the cursor moved to, by default", () => {
    expect(nearest(DEFAULT_HATS)).toEqual(["default"]);
  });

  it("leaves that word its colored hat with balanced stability", () => {
    expect(nearest(BALANCED)).toEqual(["green"]);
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

  /** Intent (docs/hats.md, "Cards and panels": the window allocates over a page's lines and its own as one view; FORK-1411 makes the page an editor of its own): a card's words rank by distance down the window beside the window's own. */
  it("gives a card's words near the cursor a hat before far window words, when the window has more words than hats", () => {
    forgetHats();
    const lines = linesOf(Array.from({ length: 8 }, () => "a"));
    inCard(lines, [5, 7]);
    // Six hats take a letter; the cursor sits on line 6, so lines 0 and 1 are the farthest and stay bare.
    const hats = allocateOver(lines, DEFAULT_HATS, { x: 0, y: 120 });
    expect(hats.map((hat) => lineIn(lines, hat)).sort((a, b) => a - b)).toEqual([2, 3, 4, 5, 6, 7]);
  });

  /** Intent (FORK-25 plan card: hats match VS Code, whose one document ranks words as far from the cursor in reading order): a card's line above the cursor and a window line below it, as far away, rank as one editor's lines would. */
  it("gives the line above the cursor the better hat when a card's line and a window line are as far from it", () => {
    forgetHats();
    const lines = linesOf(["a", "a", "a"]);
    inCard(lines, [0]);
    const hats = allocateOver(lines, DEFAULT_HATS, { x: 0, y: 20 });
    const styleOn = (at: number) => hats.find((hat) => lineIn(lines, hat) === at)?.hatStyle;
    expect([styleOn(1), styleOn(0), styleOn(2)]).toEqual(["default", "blue", "green"]);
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
 * Intent: word separators are a setting, so hats can match VS Code (the captain's answer on the Cursorless hats card,
 * Dec 17). Each expected hat is written down from VS Code's own words for `cursorless.wordSeparators`: a separator
 * keeps an identifier one word.
 */
describe("Settings' word separators", () => {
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
});
