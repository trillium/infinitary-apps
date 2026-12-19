import { DEFAULT_HATS } from "@shared/hats";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { personsClick } from "../../src/renderer/src/hats/doorPress";
import {
  forgetHats,
  latestPlacement,
  placeHats,
  windowIde,
} from "../../src/renderer/src/hats/hatAllocator";
import { applyHats, resetHats, toggleHats } from "../../src/renderer/src/hats/hatsState";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";

/**
 * Intent (FORK-25, approved part talon-door): a spoken Cursorless command that
 * Talon sends through the command server runs in the window on the hat a
 * person sees, in a real Chromium layout; and when a command opens a box, the
 * cursor stays there (the captain's Dec 17 answer on the hats card).
 */

const mounted: HTMLElement[] = [];

function mount(html: string): HTMLElement {
  const root = document.createElement("div");
  root.style.font = "16px monospace";
  root.innerHTML = html;
  document.body.append(root);
  mounted.push(root);
  return root;
}

/** What the overlay does on each scan: place the hats and keep the placement for the engine. */
function drawHats() {
  const scan = scanHatLines();
  const placed = placeHats(scan, DEFAULT_HATS, { x: 0, y: 0 });
  scan.release();
  return placed;
}

const noCommands = async () => ({ ran: false, message: "no window command in this test" });

beforeEach(() => {
  resetHats();
  applyHats({ ...DEFAULT_HATS, enabled: true, showOnStart: true });
  forgetHats();
});

afterEach(() => {
  for (const root of mounted.splice(0)) root.remove();
  window.getSelection()?.removeAllRanges();
  document.querySelector("[data-cursorless-ranges]")?.remove();
});

function takeHatTarget(hat: { style: string; grapheme: string } | undefined) {
  return {
    type: "primitive",
    mark: {
      type: "decoratedSymbol",
      symbolColor: hat?.style ?? "",
      character: hat?.grapheme ?? "",
    },
  };
}

/** Cursorless's command for "take <hat>" with a hat's own color and character. */
function takeHat(style: string, character: string) {
  return {
    version: 7,
    spokenForm: "take",
    usePrePhraseSnapshot: false,
    action: {
      name: "setSelection",
      target: {
        type: "primitive",
        mark: { type: "decoratedSymbol", symbolColor: style, character },
      },
    },
  };
}

test("take on a hat selects the word that wears it, as VS Code does", async () => {
  mount("<p>alpha beta gamma</p>");
  const hats = drawHats();
  const beta = hats.find((hat) => hat.word === "beta");
  expect(beta).toBeDefined();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [takeHat(beta?.style ?? "", beta?.grapheme ?? "")],
    noCommands,
  );
  expect(answer.message).toBe("Done");
  expect(answer.ran).toBe(true);
  expect(window.getSelection()?.toString()).toBe("beta");
});

test("an edit on read-only text is refused in words and changes nothing", async () => {
  mount("<p>alpha beta gamma</p>");
  const hat = drawHats().find((placed) => placed.word === "beta");
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [
      {
        ...takeHat(hat?.style ?? "", hat?.grapheme ?? ""),
        action: { name: "remove", target: takeHatTarget(hat) },
      },
    ],
    noCommands,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toContain("read-only");
});

test("chuck on a word in a message box removes it through the box's own edit", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`);
  const hat = drawHats().find((placed) => placed.word === "beta");
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [{ ...takeHat("", ""), action: { name: "remove", target: takeHatTarget(hat) } }],
    noCommands,
  );
  expect(answer.ran).toBe(true);
  expect(document.querySelector("textarea")?.value).toBe("alpha gamma");
});

test("hiding hats leaves scopes working and takes a hat's name away", async () => {
  mount("<p>alpha beta</p>");
  const hat = drawHats().find((placed) => placed.word === "beta");
  toggleHats(false);
  const named = await runCommandServerRequest(
    "cursorless.command",
    [takeHat(hat?.style ?? "", hat?.grapheme ?? "")],
    noCommands,
  );
  expect(named.ran).toBe(false);
  const line = await runCommandServerRequest(
    "cursorless.command",
    [
      {
        version: 7,
        spokenForm: "take line",
        usePrePhraseSnapshot: false,
        action: {
          name: "setSelection",
          target: {
            type: "primitive",
            modifiers: [{ type: "containingScope", scopeType: { type: "line" } }],
          },
        },
      },
    ],
    noCommands,
  );
  expect(line.message).toBe("Done");
  expect(window.getSelection()?.toString()).toBe("alpha beta");
});

test("toggleDecorations with false hides the hats and with true shows them", async () => {
  await runCommandServerRequest("cursorless.toggleDecorations", [false], noCommands);
  const { hatsView } = await import("../../src/renderer/src/hats/hatsState");
  expect(hatsView().showing).toBe(false);
  await runCommandServerRequest("cursorless.toggleDecorations", [true], noCommands);
  expect(hatsView().showing).toBe(true);
});

test("a command Infinitary does not answer is refused by its id", async () => {
  const answer = await runCommandServerRequest("workbench.action.quickOpen", [], noCommands);
  expect(answer).toEqual({
    ran: false,
    message: "Infinitary does not answer workbench.action.quickOpen",
  });
});

test("with Cursorless off nothing runs", async () => {
  applyHats({ ...DEFAULT_HATS, enabled: false });
  const answer = await runCommandServerRequest("cursorless.toggleDecorations", [], noCommands);
  expect(answer.ran).toBe(false);
});

/**
 * Cursorless puts the old selection back after a custom command. A command
 * that opened a box and moved focus into it must keep the cursor there.
 */
test("a command that opens a box keeps the cursor in it", async () => {
  const root = mount(
    `<p>alpha beta</p><textarea id="reply" data-composer-field>draft</textarea><div id="slot"></div>`,
  );
  root.querySelector<HTMLTextAreaElement>("#reply")?.focus();
  const hat = drawHats().find((placed) => placed.word === "beta");
  const openBox = async (id: string) => {
    expect(id).toBe("cards.annotate");
    const box = document.createElement("textarea");
    box.id = "note";
    root.querySelector("#slot")?.append(box);
    box.focus();
    return { ran: true, message: "ok" };
  };
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [
      {
        version: 7,
        spokenForm: "annotate beta",
        usePrePhraseSnapshot: false,
        action: {
          name: "executeCommand",
          commandId: "cards.annotate",
          target: takeHatTarget(hat),
        },
      },
    ],
    openBox,
  );
  expect(answer.ran).toBe(true);
  expect(document.activeElement?.id).toBe("note");
  expect(latestPlacement()).not.toBeNull();
});

/** The hat on a word, as the overlay drew it, as a Cursorless mark. */
function hatOn(word: string) {
  const hat = drawHats().find((placed) => placed.word === word);
  expect(hat, `a hat on ${word}`).toBeDefined();
  return takeHatTarget(hat);
}

function command(action: Record<string, unknown>) {
  return { version: 7, spokenForm: "", usePrePhraseSnapshot: false, action };
}

const lineScope = {
  type: "primitive",
  modifiers: [{ type: "containingScope", scopeType: { type: "line" } }],
};

test("change on a word leaves the cursor where the word was, with nothing selected after it", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "clearAndSetSelection", target: hatOn("beta") })],
    noCommands,
  );
  expect(answer.ran).toBe(true);
  expect(box.value).toBe("alpha  gamma");
  expect([box.selectionStart, box.selectionEnd]).toEqual([6, 6]);
});

test("chuck line acts on the line the cursor is on, in a message of several lines", async () => {
  mount(`<textarea data-composer-field style="width:300px;height:90px">one\ntwo\nthree</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  box.focus();
  box.setSelectionRange(9, 9);
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "remove", target: lineScope })],
    noCommands,
  );
  expect(answer.ran).toBe(true);
  expect(box.value).toBe("one\ntwo");
});

test("chuck line empties a message of one line", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  box.focus();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "remove", target: lineScope })],
    noCommands,
  );
  expect(answer.ran).toBe(true);
  expect(box.value).toBe("");
});

test("bring writes a word from the page into an empty message box", async () => {
  mount(`<p>alpha beta</p><textarea data-composer-field style="width:300px"></textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  box.focus();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "replaceWithTarget",
        source: hatOn("beta"),
        destination: { type: "implicit" },
      }),
    ],
    noCommands,
  );
  expect(answer.message).toBe("Done");
  expect(box.value).toBe("beta");
});

test("carve on two words removes both and puts both on the clipboard", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const copied = vi.spyOn(windowIde.clipboard, "writeText").mockResolvedValue(undefined);
  const target = {
    type: "list",
    elements: [hatOn("alpha"), hatOn("gamma")],
  };
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "cutToClipboard", target })],
    noCommands,
  );
  expect(answer.ran).toBe(true);
  expect(box.value.trim()).toBe("beta");
  expect(copied).toHaveBeenCalledWith("alpha\ngamma");
  copied.mockRestore();
});

test("a command that would add a second selection is refused in words", async () => {
  mount("<p>alpha beta gamma</p>");
  const target = { type: "list", elements: [hatOn("alpha"), hatOn("gamma")] };
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "setSelection", target })],
    noCommands,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toContain("one selection");
});

test("paste writes what the clipboard held when the request began", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  box.focus();
  box.setSelectionRange(5, 5);
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "pasteFromClipboard", destination: { type: "implicit" } })],
    noCommands,
    { clipboard: " pasted", prePhrase: null },
  );
  expect(answer.ran).toBe(true);
  expect(box.value).toBe("alpha pasted");
});

test("follow presses a button that is on, and refuses one that is off or gone", async () => {
  const root = mount(`<button id="on">Save</button><button id="off" disabled>Discard</button>`);
  let pressed = 0;
  root.querySelector("#on")?.addEventListener("click", (event) => {
    // The page's own buttons count only a person's click (`personsClick`).
    if (!personsClick(event)) return;
    pressed += 1;
  });
  const on = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "followLink", target: hatOn("Save") })],
    noCommands,
  );
  expect(on.ran).toBe(true);
  expect(pressed).toBe(1);
  const off = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "followLink", target: hatOn("Discard") })],
    noCommands,
  );
  expect(off.ran).toBe(false);
  expect(off.message).toContain("cannot be pressed");
});

test("a command names the hats drawn when the phrase began, not those of a window that has changed since", async () => {
  mount(`<p id="words">alpha beta</p>`);
  const target = hatOn("beta");
  const phrase = { clipboard: "", prePhrase: "1" };
  const first = await runCommandServerRequest(
    "cursorless.command",
    [{ ...command({ name: "setSelection", target }), usePrePhraseSnapshot: true }],
    noCommands,
    phrase,
  );
  expect(first.ran).toBe(true);
  expect(window.getSelection()?.toString()).toBe("beta");
  // The window changes while the person is still speaking the same phrase.
  (document.querySelector("#words") as HTMLElement).textContent = "gamma delta";
  const second = await runCommandServerRequest(
    "cursorless.command",
    [{ ...command({ name: "setSelection", target }), usePrePhraseSnapshot: true }],
    noCommands,
    phrase,
  );
  expect(second.ran).toBe(false);
  expect(second.message).toContain("moved");
});

test("a flash draws over a word and goes", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  try {
    mount("<p>alpha beta</p>");
    drawHats();
    const placement = latestPlacement();
    const editor = placement?.editors.page;
    expect(editor).toBeTruthy();
    await windowIde.flashRanges([
      {
        style: "referenced" as never,
        editor: editor as never,
        range: {
          type: "character",
          start: { line: 0, character: 0 },
          end: { line: 0, character: 5 },
        } as never,
      },
    ]);
    expect(document.querySelectorAll("[data-cursorless-range]").length).toBeGreaterThan(0);
    vi.advanceTimersByTime(400);
    expect(document.querySelectorAll("[data-cursorless-range]").length).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
