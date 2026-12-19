import { DEFAULT_HATS } from "@shared/hats";
import { afterEach, beforeEach, expect, test } from "vitest";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { forgetHats, latestPlacement, placeHats } from "../../src/renderer/src/hats/hatAllocator";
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
