import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { DEFAULT_HATS } from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Cursorless hats on the iPhone (docs/hats.md, "On the iPhone") run the desktop window's own allocator and hat mode
// keys from one bundled script, `HatsEngine.generated.js`, which the app runs in JavaScriptCore with nothing but the
// language itself. This file runs the script every build writes (scripts/phone-files.ts) the same way and owns its
// seam: the lines the phone reads in frame become hats, and keys become hat mode steps.
// Fixture: lines as the phone's screen reading hands them over, a Tasks list's titles in window points.
type Hat = {
  line: number;
  start: number;
  end: number;
  at: number;
  style: string;
  grapheme: string;
  word: string;
};
type Call = (input?: string) => string;
type Engine = {
  allocate: Call;
  configure: Call;
  forget: Call;
  step: Call;
  settings: Call;
  notice: Call;
};

function load(): Engine {
  const script = readFileSync(
    join(import.meta.dirname, "../ios/Infinitary/InfinitaryApp/HatsEngine.generated.js"),
    "utf8",
  );
  const sandbox: Record<string, unknown> = {};
  vm.runInNewContext(script, sandbox);
  return sandbox.PhoneHatsEngine as Engine;
}

const engine = load();
const lines = (texts: string[]) =>
  texts.map((text, at) => ({ text, left: 16, top: 100 + at * 44 }));
const allocate = (texts: string[]) =>
  JSON.parse(
    engine.allocate(
      JSON.stringify({ lines: lines(texts), row: DEFAULT_HATS, at: { x: 200, y: 100 } }),
    ),
  ) as Hat[];
const byWord = (texts: string[], hats: Hat[]) =>
  Object.fromEntries(
    hats.map((hat) => [`${texts[hat.line]}/${hat.word}`, `${hat.style} ${hat.grapheme}`]),
  );

beforeEach(() => engine.forget());

/** Intent: the captain's words on the iPhone limits card: "they need to be reallocated based on viewport, eg what is in frame". */
describe("hats over the lines in frame", () => {
  const before = [
    "Fix login timeout",
    "Cursorless hats in the iPhone app",
    "Release notes for alpha",
    "Sync the fork",
  ];
  const after = [
    "Release notes for alpha",
    "Sync the fork",
    "Trim the agent memory",
    "Phone journey for hats",
  ];

  it("keeps a word's hat when its line moves in frame, and gives hats only to the words now in frame", () => {
    const first = byWord(before, allocate(before));
    const second = byWord(after, allocate(after));
    for (const word of [
      "Release notes for alpha/notes",
      "Sync the fork/Sync",
      "Sync the fork/fork",
    ])
      expect(second[word]).toBe(first[word]);
    expect(Object.keys(second).some((key) => key.startsWith("Fix login timeout"))).toBe(false);
    expect(second["Phone journey for hats/journey"]).toBeDefined();
  });

  // The Tasks list's rows as the phone read them, then scrolled so the nautical row sits under the top bar's blur,
  // which hides its key: the reading of that row then lacks it, as in a phone journey's run.
  const rows = [
    "SCR-14 Check the keel",
    "SCR-15 Check the lantern",
    "SCR-16 Check the mooring",
    "SCR-17 Check the nautical",
    "SCR-18 Check the offshore",
  ];
  const scrolled = [
    "Check the nautical",
    "SCR-18 Check the offshore",
    "SCR-19 Check the pier",
    "SCR-20 Check the quay",
  ];

  it("keeps a word's hat when its line is read a little differently, and a line read the same keeps its own", () => {
    const first = byWord(rows, allocate(rows));
    const second = byWord(scrolled, allocate(scrolled));
    for (const word of ["nautical", "Check", "the"]) {
      expect(first[`SCR-17 Check the nautical/${word}`], word).toBeDefined();
      expect(second[`Check the nautical/${word}`], word).toBe(
        first[`SCR-17 Check the nautical/${word}`],
      );
    }
    for (const word of ["SCR", "Check", "the", "offshore"]) {
      expect(first[`SCR-18 Check the offshore/${word}`], word).toBeDefined();
      expect(second[`SCR-18 Check the offshore/${word}`], word).toBe(
        first[`SCR-18 Check the offshore/${word}`],
      );
    }
  });

  it("puts each hat over a character of its own word", () => {
    for (const hat of allocate(before)) {
      expect(hat.at).toBeGreaterThanOrEqual(hat.start);
      expect(hat.at).toBeLessThan(hat.end);
      const text = before[hat.line] ?? "";
      expect(text.slice(hat.start, hat.end)).toBe(hat.word);
      expect(text.charAt(hat.at).toLowerCase()).toBe(hat.grapheme);
    }
  });
});

/** Intent: desktop hat mode's keys (docs/hats.md, "Hat mode"), the same on the phone. */
describe("hat mode keys", () => {
  const press = (key: string, extra: Record<string, boolean> = {}) => ({
    key,
    code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key,
    meta: false,
    ctrl: false,
    alt: false,
    shift: false,
    ...extra,
  });
  const step = (
    taking: { action: string; typed: string },
    key: ReturnType<typeof press>,
    hats: Hat[],
  ) => JSON.parse(engine.step(JSON.stringify({ taking, press: key, hats })));

  it("names a grey hat by its character and takes the word", () => {
    const hats = allocate(["Sync the fork"]);
    const grey = hats.findIndex((hat) => hat.style === "default");
    expect(step({ action: "take", typed: "" }, press(hats[grey]?.grapheme ?? ""), hats)).toEqual({
      kind: "hat",
      index: grey,
      action: "take",
      writes: false,
    });
  });

  it("chooses chuck with Control-X, which writes", () => {
    const hats = allocate(["Sync the fork"]);
    const chuck = step({ action: "take", typed: "" }, press("x", { ctrl: true }), hats);
    expect(chuck).toEqual({ kind: "wait", taking: { action: "chuck", typed: "" } });
    expect(step(chuck.taking, press(hats[0]?.grapheme ?? ""), hats)).toMatchObject({
      kind: "hat",
      action: "chuck",
      writes: true,
    });
  });

  it("says no hat is named by keys nothing wears, and leaves on Escape", () => {
    const hats = allocate(["Sync"]);
    expect(step({ action: "take", typed: "" }, press("q"), hats)).toEqual({
      kind: "none",
      taking: { action: "take", typed: "" },
      notice: m.hatsNoHat({ keys: "q" }),
    });
    expect(step({ action: "take", typed: "" }, press("Escape"), hats)).toEqual({ kind: "leave" });
  });
});

/** Intent: the computer's colour and shape rows choose the phone's hats, as they choose the window's (docs/hats.md). */
describe("hat styles", () => {
  it("dresses words in only the colours and shapes the computer's row turns on", () => {
    const row = {
      ...DEFAULT_HATS,
      colors: { ...DEFAULT_HATS.colors, blue: false, red: false, pink: false, yellow: false },
      shapes: { ...DEFAULT_HATS.shapes, bolt: true },
    };
    // Seven one-letter words share one character, so each hat on them needs its own style.
    const hats = JSON.parse(
      engine.allocate(
        JSON.stringify({ lines: lines(["a a a a a a a"]), row, at: { x: 200, y: 100 } }),
      ),
    ) as Hat[];
    expect(hats.map((hat) => hat.style).sort()).toEqual([
      "default",
      "default-bolt",
      "green",
      "green-bolt",
    ]);
  });
});

/**
 * Intent: the phone's hats split identifiers with the computer's saved word separators row, as the desktop window does
 * (the ask of "iPhone hats follow the computer's word separators"). Each expected word is written down from VS Code's
 * own words for `cursorless.wordSeparators`: a separator keeps an identifier one word.
 */
describe("the computer's word separators", () => {
  afterEach(() => engine.configure("null"));

  const hatWords = (text: string) =>
    allocate([text])
      .map((hat) => hat.word)
      .sort();

  it("splits identifiers by the row the computer saved, and again by the next one", () => {
    expect(hatWords("tide-table dock_log")).toEqual(["-", "dock_log", "table", "tide"]);
    engine.configure(JSON.stringify({ wordSeparators: ["_", "-"] }));
    expect(hatWords("tide-table dock_log")).toEqual(["dock_log", "tide-table"]);
    engine.configure(JSON.stringify({ wordSeparators: ["-"] }));
    expect(hatWords("tide-table dock_log")).toEqual(["_", "dock", "log", "tide-table"]);
  });

  it("splits at VS Code's default once a computer keeps no row, or one that cannot be read", () => {
    for (const unread of ["null", '{"wordSeparators":"-"}']) {
      engine.configure(JSON.stringify({ wordSeparators: ["-"] }));
      engine.configure(unread);
      expect(hatWords("tide-table dock_log"), unread).toEqual(["-", "dock_log", "table", "tide"]);
    }
  });
});

/** Intent: a row that cannot be read is the defaults, which have the switch on (docs/hats.md, "The setting"). */
describe("the computer's row", () => {
  it("reads as the defaults when it cannot be read", () => {
    expect(JSON.parse(engine.settings('{"enabled":"maybe"}'))).toEqual(DEFAULT_HATS);
    expect(
      JSON.parse(engine.settings(JSON.stringify({ ...DEFAULT_HATS, enabled: false }))).enabled,
    ).toBe(false);
  });
});

/** Intent (FORK-928 review, finding f-phone-refusal-words): the phone edits only its message box, so its refusals keep the words that name the message boxes, not the desktop's words for every text box. */
describe("the phone's refusal words", () => {
  it("say message boxes, as the phone can write only there", () => {
    expect(engine.notice("notEditable")).toBe("Chuck and change work only in the message boxes");
    expect(engine.notice("noTextBox")).toBe("There is no message box to bring the word into");
  });
});
