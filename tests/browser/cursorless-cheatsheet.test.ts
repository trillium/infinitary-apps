import { DEFAULT_HATS } from "@shared/hats";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { applyCheatsheet, resetCheatsheet } from "../../src/renderer/src/hats/cheatsheetState";
import {
  ACTION_SUPPORT,
  refusalOf,
  WORKING_MARKS,
  WORKING_MODIFIERS,
  WORKING_PAIRS,
  WORKING_SCOPES,
} from "../../src/renderer/src/hats/cursorlessSupport";
import { forgetHats, placeHats } from "../../src/renderer/src/hats/hatAllocator";
import { applyHats, resetHats } from "../../src/renderer/src/hats/hatsState";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";

/**
 * Intent (FORK-907 part cheatsheet-panel, the approved plan): the support
 * table the Cheatsheet lists is the truth. Every action the table says works
 * runs through the engine in a real page, on any word or in a message box as
 * the table says, and every other action is refused in the table's words, so
 * the page never promises what the window cannot do.
 */

const mounted: HTMLElement[] = [];
const noCommands = async () => ({ ran: true, message: "ran" });
const TEXT = "alpha beta gamma\ndelta epsilon";

function mount(html: string) {
  const root = document.createElement("div");
  root.style.font = "16px monospace";
  root.innerHTML = html;
  document.body.append(root);
  mounted.push(root);
  return root;
}

function drawHats() {
  const scan = scanHatLines();
  const placed = placeHats(scan, DEFAULT_HATS, { x: 0, y: 0 });
  scan.release();
  return placed;
}

function hatOn(word: string) {
  const hat = drawHats().find((placed) => placed.word === word);
  expect(hat, `a hat on ${word}`).toBeDefined();
  return {
    type: "primitive",
    mark: {
      type: "decoratedSymbol",
      symbolColor: hat?.style ?? "",
      character: hat?.grapheme ?? "",
    },
  };
}

// The headless page refuses clipboard writes; the engine's own copy and cut are what the test runs.
const clipboard = {
  text: "",
  writeText: async (text: string) => {
    clipboard.text = text;
  },
  readText: async () => clipboard.text,
};

beforeEach(() => {
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
  resetHats();
  applyHats({ ...DEFAULT_HATS, enabled: true, showOnStart: true });
  forgetHats();
});

afterEach(() => {
  for (const root of mounted.splice(0)) root.remove();
  window.getSelection()?.removeAllRanges();
  document.querySelector("[data-cursorless-ranges]")?.remove();
});

const to = (target: unknown) => ({ type: "primitive", insertionMode: "to", target });
const after = (target: unknown) => ({ type: "primitive", insertionMode: "after", target });

/** One command of each action, with the arguments its descriptor needs. */
function descriptorOf(name: string): Record<string, unknown> {
  const beta = hatOn("beta");
  const gamma = hatOn("gamma");
  switch (name) {
    case "replaceWithTarget":
    case "moveToTarget":
      return { name, source: beta, destination: to(gamma) };
    case "swapTargets":
      return { name, target1: beta, target2: gamma };
    case "callAsFunction":
      return { name, callee: beta, argument: gamma };
    case "pasteFromClipboard":
      return { name, destination: after(gamma) };
    case "executeCommand":
      return { name, commandId: "cards.annotate", target: beta };
    case "replace":
      return { name, replaceWith: ["x"], destination: to(beta) };
    case "editNew":
      return { name, destination: after(beta) };
    case "wrapWithPairedDelimiter":
    case "rewrapWithPairedDelimiter":
      return { name, left: "(", right: ")", target: beta };
    case "insertSnippet":
      return {
        name,
        snippetDescription: { type: "custom", body: "snip" },
        destination: after(beta),
      };
    case "wrapWithSnippet":
      return {
        name,
        snippetDescription: { type: "custom", body: "[$body]", variableName: "body" },
        target: beta,
      };
    case "parsed":
      return { name, content: "take <target1>", arguments: [beta] };
    default:
      return { name, target: beta };
  }
}

/** The page each action runs on: a link for the ones that follow one, a pair for the one that rewraps. */
function fixtureOf(name: string, where: string) {
  if (name.startsWith("followLink"))
    return `<p>alpha <button type="button">beta</button> gamma</p>`;
  if (name === "rewrapWithPairedDelimiter") {
    return `<textarea data-composer-field style="width:300px;height:80px">alpha (beta) gamma</textarea>`;
  }
  return where === "any"
    ? `<p>${TEXT.replace("\n", " ")}</p>`
    : `<textarea data-composer-field style="width:300px;height:80px">${TEXT}</textarea>`;
}

const ACTIONS = Object.keys(ACTION_SUPPORT);

describe("every action of Cursorless's grammar", () => {
  test.each(ACTIONS)("%s is run or refused as the support table says", async (name) => {
    const row = ACTION_SUPPORT[name as keyof typeof ACTION_SUPPORT];
    // A message box holds every word, so a hat there names the word for any row; a plain
    // paragraph is the read-only text a row marked `any` must also work on.
    mount(fixtureOf(name, row.where));
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [{ version: 7, spokenForm: "", usePrePhraseSnapshot: false, action: descriptorOf(name) }],
      noCommands,
    );
    if (row.where === "none") {
      expect(answer.ran).toBe(false);
      expect(answer.message).toBe(refusalOf(name));
    } else {
      expect(answer.message, `${name} on ${row.where}`).not.toBe(refusalOf(name));
      expect(answer.ran, `${name}: ${answer.message}`).toBe(true);
    }
  });
});

describe("the words the page lists besides actions", () => {
  const run = async (target: unknown, text = TEXT) => {
    mount(`<textarea data-composer-field style="width:300px;height:80px">${text}</textarea>`);
    return runCommandServerRequest(
      "cursorless.command",
      [
        {
          version: 7,
          spokenForm: "",
          usePrePhraseSnapshot: false,
          action: { name: "setSelection", target },
        },
      ],
      noCommands,
    );
  };

  /** The hat on a word of a box holding `text`, drawn after the box is there. */
  const hatOnIn = (word: string, text: string) => {
    mount(`<textarea data-composer-field style="width:300px;height:80px">${text}</textarea>`);
    return hatOn(word);
  };

  test.each(WORKING_SCOPES)("the %s scope finds text", async (scope) => {
    const inside = scope === "url" ? "see https://beta.example.com now" : TEXT;
    const answer = await run(
      {
        ...hatOnIn("beta", inside),
        modifiers: [{ type: "containingScope", scopeType: { type: scope } }],
      },
      inside,
    );
    expect(answer.ran, answer.message).toBe(true);
  });

  test("a scope of code finds nothing, so the page does not list it", async () => {
    const answer = await run({
      type: "primitive",
      modifiers: [{ type: "containingScope", scopeType: { type: "functionName" } }],
    });
    expect(answer.ran).toBe(false);
  });

  const command = (action: Record<string, unknown>) =>
    runCommandServerRequest(
      "cursorless.command",
      [{ version: 7, spokenForm: "", usePrePhraseSnapshot: false, action }],
      noCommands,
    );

  const PAIR_TEXT: Record<(typeof WORKING_PAIRS)[number], string> = {
    doubleQuotes: `say "alpha beta" now`,
    singleQuotes: `say 'alpha beta' now`,
    backtickQuotes: "say `alpha beta` now",
    parentheses: "say (alpha beta) now",
    curlyBrackets: "say {alpha beta} now",
    squareBrackets: "say [alpha beta] now",
    angleBrackets: "say <alpha beta> now",
    any: `say (alpha beta) now`,
  };
  test.each(WORKING_PAIRS)("the %s paired delimiter finds its pair", async (pair) => {
    const text = PAIR_TEXT[pair];
    const target = {
      ...hatOnIn("beta", text),
      modifiers: [
        { type: "containingScope", scopeType: { type: "surroundingPair", delimiter: pair } },
      ],
    };
    const answer = await command({ name: "setSelection", target });
    expect(answer.ran, `${pair}: ${answer.message}`).toBe(true);
  });

  // Cursorless's mark type for each reference id the page lists.
  const MARK_TYPE = {
    currentSelection: "cursor",
    previousTarget: "that",
    previousSource: "source",
    nothing: "nothing",
  } as const;
  test.each(WORKING_MARKS)("the %s mark runs", async (mark) => {
    mount(`<textarea data-composer-field style="width:300px;height:80px">${TEXT}</textarea>`);
    // Marks of an earlier command: a bring names a source and a that.
    const first = await command({
      name: "replaceWithTarget",
      source: hatOn("beta"),
      destination: to(hatOn("gamma")),
    });
    expect(first.ran, first.message).toBe(true);
    const target = { type: "primitive", mark: { type: MARK_TYPE[mark] } };
    // Nothing names no place to select, so it is a paste's place to put nothing.
    const answer = await command(
      mark === "nothing"
        ? { name: "pasteFromClipboard", destination: to(target) }
        : { name: "setSelection", target },
    );
    expect(answer.ran, `${mark}: ${answer.message}`).toBe(true);
  });

  const RANGES = {
    rangeExclusive: { excludeAnchor: true, excludeActive: true },
    rangeInclusive: { excludeAnchor: false, excludeActive: false },
    rangeExcludingEnd: { excludeAnchor: false, excludeActive: true },
  } as const;
  const LISTED_RANGES = ["rangeExclusive", "rangeInclusive", "rangeExcludingEnd"] as const;
  test.each(LISTED_RANGES)("the %s compound target selects a range", async (range) => {
    mount(`<textarea data-composer-field style="width:300px;height:80px">${TEXT}</textarea>`);
    const answer = await command({
      name: "setSelection",
      target: {
        type: "range",
        anchor: hatOn("alpha"),
        active: hatOn("gamma"),
        ...RANGES[range],
      },
    });
    expect(answer.ran, `${range}: ${answer.message}`).toBe(true);
  });

  type Modifier = (typeof WORKING_MODIFIERS)[number];
  // These set several selections, so the forms below run them on commands that take several targets.
  type MultiModifier = "everyScope" | "excludeInterior" | "keepEmptyFilter";
  const MULTI: readonly MultiModifier[] = ["everyScope", "excludeInterior", "keepEmptyFilter"];
  const word = { type: "word" };
  const MODIFIERS: Record<Exclude<Modifier, MultiModifier>, unknown[]> = {
    ordinalScope: [{ type: "ordinalScope", scopeType: word, start: 0, length: 1 }],
    relativeScope: [
      { type: "relativeScope", scopeType: word, offset: 1, length: 1, direction: "forward" },
    ],
    interiorOnly: [{ type: "interiorOnly" }],
    leading: [{ type: "leading" }],
    trailing: [{ type: "trailing" }],
    extendThroughStartOf: [{ type: "extendThroughStartOf" }],
    extendThroughEndOf: [{ type: "extendThroughEndOf" }],
    startOf: [{ type: "startOf" }],
    endOf: [{ type: "endOf" }],
    keepContentFilter: [{ type: "keepContentFilter" }],
  };

  test.each(
    WORKING_MODIFIERS.filter(
      (m): m is Exclude<Modifier, MultiModifier> => !MULTI.includes(m as MultiModifier),
    ),
  )("the %s modifier is understood", async (modifier) => {
    const text = `say "alpha beta" now`;
    mount(`<textarea data-composer-field style="width:300px;height:80px">${text}</textarea>`);
    const answer = await run(
      { ...hatOn(modifier === "trailing" ? "alpha" : "beta"), modifiers: MODIFIERS[modifier] },
      text,
    );
    expect(answer.ran, `${modifier}: ${answer.message}`).toBe(true);
  });

  describe("the forms that set several targets", () => {
    const MANY_TEXT = "say (alpha beta) now\n\nlast";
    const forms = {
      and: () => ({ type: "list", elements: [hatOn("alpha"), hatOn("now")] }),
      every: () => ({ ...hatOn("alpha"), modifiers: [{ type: "everyScope", scopeType: word }] }),
      bounds: () => ({
        ...hatOn("alpha"),
        modifiers: [
          {
            type: "containingScope",
            scopeType: { type: "surroundingPair", delimiter: "parentheses" },
          },
          { type: "excludeInterior" },
        ],
      }),
      empty: () => ({
        ...hatOn("alpha"),
        modifiers: [
          { type: "everyScope", scopeType: { type: "line" } },
          { type: "keepEmptyFilter" },
        ],
      }),
    };
    test.each(Object.keys(forms))("%s runs with chuck and carve", async (name) => {
      for (const action of ["remove", "cutToClipboard"]) {
        mount(
          `<textarea data-composer-field style="width:300px;height:80px">${MANY_TEXT}</textarea>`,
        );
        const answer = await command({ name: action, target: forms[name as keyof typeof forms]() });
        expect(answer.ran, `${action} ${name}: ${answer.message}`).toBe(true);
      }
    });
    test("an and list and every word of a selection on take are refused, as the window has one selection", async () => {
      mount(
        `<textarea data-composer-field style="width:300px;height:80px">${MANY_TEXT}</textarea>`,
      );
      const selected = await command({
        name: "setSelection",
        target: {
          type: "range",
          anchor: hatOn("alpha"),
          active: hatOn("now"),
          excludeAnchor: false,
          excludeActive: false,
        },
      });
      expect(selected.ran, selected.message).toBe(true);
      const everyWord = {
        type: "primitive",
        mark: { type: "cursor" },
        modifiers: [{ type: "everyScope", scopeType: word }],
      };
      for (const target of [forms.and(), everyWord]) {
        const answer = await command({ name: "setSelection", target });
        expect(answer.ran).toBe(false);
        expect(answer.message).toMatch(/one selection/);
      }
    });
  });
});

describe("Talon's showCheatsheet request", () => {
  afterEach(() => resetCheatsheet());

  test("runs the panel's command in the window while the switch is on", async () => {
    applyCheatsheet({ enabled: true });
    const ran: string[] = [];
    const answer = await runCommandServerRequest("cursorless.showCheatsheet", [], async (id) => {
      ran.push(id);
      return { ran: true, message: "ran" };
    });
    expect(ran).toEqual(["panel:cursorless/open"]);
    expect(answer.ran).toBe(true);
  });

  test("is refused in words, and runs nothing, while the switch is off", async () => {
    applyCheatsheet({ enabled: false });
    const ran: string[] = [];
    const answer = await runCommandServerRequest("cursorless.showCheatsheet", [], async (id) => {
      ran.push(id);
      return { ran: true, message: "ran" };
    });
    expect(ran).toEqual([]);
    expect(answer.ran).toBe(false);
    expect(answer.message).toMatch(/cheatsheet/i);
  });
});
