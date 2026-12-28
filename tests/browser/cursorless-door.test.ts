import { DEFAULT_HATS } from "@shared/hats";
import { expect, onTestFinished, test, vi } from "vitest";
import { useShellStore } from "../../src/renderer/src/app/store";
import { useCardFind } from "../../src/renderer/src/cards/cardFind";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { Range } from "../../src/renderer/src/cursorless/lib-common/index";
import { personsClick } from "../../src/renderer/src/hats/doorPress";
import { latestPlacement, windowIde } from "../../src/renderer/src/hats/hatAllocator";
import { applyHats, applyTypeAtCursor, toggleHats } from "../../src/renderer/src/hats/hatsState";
import { actionNameOf } from "../../src/renderer/src/hats/windowEditor";

import {
  command,
  drawHats,
  hatOn,
  installDoorPage,
  mount,
  noCommands,
  phraseBegins,
  takeHatTarget,
} from "./cursorlessDoorKit";

/**
 * Intent (FORK-25, approved part talon-door): a spoken Cursorless command that
 * Talon sends through the command server runs in the window on the hat a
 * person sees, in a real Chromium layout; and when a command opens a box, the
 * cursor stays there (the captain's Dec 17 answer on the hats card).
 */

installDoorPage();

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
  const shown = useShellStore.getState();
  useShellStore.setState({ cards: [{ id: "card-1" } as never], cardIndex: 0 });
  onTestFinished(() => useShellStore.setState({ cards: shown.cards, cardIndex: shown.cardIndex }));
  const root = mount(
    `<div data-stage-entry-id="card-1"><p>alpha beta</p><textarea id="reply" data-composer-field>draft</textarea><div id="slot"></div></div>`,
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
  box.setSelectionRange(1, 1);
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "remove", target: lineScope })],
    noCommands,
  );
  expect(answer.ran).toBe(true);
  expect(box.value).toBe("two\nthree");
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

/**
 * Talon's "link" on a hat, as Cursorless's spoken forms write it ("link" is
 * the scope type url): "follow link air" is followLink on this target.
 */
function linkOf(word: string) {
  return {
    ...hatOn(word),
    modifiers: [{ type: "containingScope", scopeType: { type: "url" } }],
  };
}

/** A person's presses of each link and button under `root`, by id; the page stays where it is. */
function pressesUnder(root: HTMLElement): Map<string, number> {
  const presses = new Map<string, number>();
  for (const control of root.querySelectorAll<HTMLElement>("a, button")) {
    presses.set(control.id, 0);
    control.addEventListener("click", (event) => {
      event.preventDefault();
      if (personsClick(event)) presses.set(control.id, (presses.get(control.id) ?? 0) + 1);
    });
  }
  return presses;
}

/**
 * Intent (FORK-863, the captain: "follow link air", where the link is the
 * scope and air is the hat): "link" is the link or button the hat's word sits
 * in, so a link that shows a name instead of its address is followed and taken
 * whole, across the bold word inside it.
 */
test("follow link on a word of a link's name presses the link, and take link selects its whole name", async () => {
  const root = mount(
    `<p>Open <a id="report" href="#report">the <b>weekly</b> report</a> before the review.</p>`,
  );
  const presses = pressesUnder(root);
  const follow = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "followLink", target: linkOf("weekly") })],
    noCommands,
  );
  expect(follow.message).toBe("Done");
  expect(presses.get("report")).toBe(1);
  const take = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "setSelection", target: linkOf("weekly") })],
    noCommands,
  );
  expect(take.message).toBe("Done");
  expect(window.getSelection()?.toString()).toBe("the weekly report");
});

/** Intent (FORK-863's goal): "follow link" works for buttons and for an address with no dot, such as staging:8300. */
test("follow link presses a button, and a link whose address has no dot", async () => {
  const root = mount(
    `<p><button id="approve" type="button">Approve build</button></p>` +
      `<p>The preview runs at <a id="preview" href="http://staging:8300">staging:8300</a> today.</p>`,
  );
  const presses = pressesUnder(root);
  for (const word of ["Approve", "staging"]) {
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [command({ name: "followLink", target: linkOf(word) })],
      noCommands,
    );
    expect(answer.message, word).toBe("Done");
  }
  expect(Object.fromEntries(presses)).toEqual({ approve: 1, preview: 1 });
});

/**
 * Intent (FORK-863's goal, "stay as close to Cursorless as possible"): an
 * address written out keeps the link Cursorless's own pattern finds, inside a
 * link, in the page's plain words and in a message box, as in VS Code.
 */
test("a written-out web address stays a link in a link, in plain words and in a message box", async () => {
  const root = mount(
    `<p>See <a id="site" href="https://alpha.dev/one">https://alpha.dev/one</a> now.</p>` +
      `<p>Or read https://beta.dev/two later.</p>` +
      `<textarea data-composer-field style="width:420px">go to https://gamma.dev/three today</textarea>`,
  );
  const presses = pressesUnder(root);
  const follow = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "followLink", target: linkOf("alpha") })],
    noCommands,
  );
  expect(follow.message).toBe("Done");
  expect(presses.get("site")).toBe(1);
  const plain = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "setSelection", target: linkOf("beta") })],
    noCommands,
  );
  expect(plain.message).toBe("Done");
  expect(window.getSelection()?.toString()).toBe("https://beta.dev/two");
  const box = root.querySelector("textarea") as HTMLTextAreaElement;
  const typed = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "setSelection", target: linkOf("gamma") })],
    noCommands,
  );
  expect(typed.message).toBe("Done");
  expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("https://gamma.dev/three");
});

/**
 * Intent (the review of FORK-57, restoring FORK-863's documented behaviour): a
 * written-out address in a paragraph that also holds a link keeps Cursorless's
 * own address scope, since only the link's own words are held by the link.
 */
test("a written-out address beside a link in one paragraph stays a link", async () => {
  mount(
    `<p>Open <a id="guide" href="#guide">the guide</a> or read https://beta.dev/two later.</p>`,
  );
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "setSelection", target: linkOf("beta") })],
    noCommands,
  );
  expect(answer.message).toBe("Done");
  expect(window.getSelection()?.toString()).toBe("https://beta.dev/two");
});

/** Cursorless's "take file": the document of the editor the cursor is in, with no hat. */
const takeFile = command({
  name: "setSelection",
  target: {
    type: "primitive",
    modifiers: [{ type: "containingScope", scopeType: { type: "document" } }],
  },
});

/** Intent (FORK-863's goal): take file selected only the first of two paragraphs of the page. */
test("take file selects every paragraph of the page", async () => {
  mount(`<p>Alpha beta-gamma. Delta epsilon.</p><p>Zeta eta.</p>`);
  const answer = await runCommandServerRequest("cursorless.command", [takeFile], noCommands);
  expect(answer.message).toBe("Done");
  expect(window.getSelection()?.toString()).toMatch(
    /^Alpha beta-gamma\. Delta epsilon\.\s+Zeta eta\.$/,
  );
});

/**
 * The page's lines are in reading order and its selection in the order of its
 * nodes; the window lays some lists out last node first (`column-reverse`).
 */
test("take file selects every paragraph when the page draws them in the reverse of their order", async () => {
  mount(
    `<div style="display:flex;flex-direction:column-reverse"><p>Second paragraph.</p><p>First paragraph.</p></div>`,
  );
  const answer = await runCommandServerRequest("cursorless.command", [takeFile], noCommands);
  expect(answer.message).toBe("Done");
  expect(window.getSelection()?.toString()).toMatch(/^Second paragraph\.\s+First paragraph\.$/);
});

/** Talon's "block" on a hat: Cursorless's paragraph scope around the hat's word. */
function blockOf(word: string) {
  return {
    ...hatOn(word),
    modifiers: [{ type: "containingScope", scopeType: { type: "paragraph" } }],
  };
}

/**
 * Intent (FORK-863's goal, take file): once a selection may span the page's
 * lines, "block" must still be the one paragraph or bullet under the hat, as
 * "take block" was reported to work; a message box keeps Cursorless's blank
 * lines between paragraphs.
 */
test("take block selects the paragraph or bullet under the hat, and a message box's paragraph between blank lines", async () => {
  const root = mount(
    `<p>Alpha <b>beta</b> gamma.</p><ul><li>Delta epsilon.</li><li>Zeta <a href="#z">eta</a> theta.</li></ul>` +
      `<textarea data-composer-field style="width:300px;height:120px">one two\nthree\n\nfour five</textarea>`,
  );
  for (const [word, block] of [
    ["beta", "Alpha beta gamma."],
    ["eta", "Zeta eta theta."],
  ] as const) {
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [command({ name: "setSelection", target: blockOf(word) })],
      noCommands,
    );
    expect(answer.message, word).toBe("Done");
    expect(window.getSelection()?.toString(), word).toBe(block);
  }
  const box = root.querySelector("textarea") as HTMLTextAreaElement;
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "setSelection", target: blockOf("five") })],
    noCommands,
  );
  expect(answer.message).toBe("Done");
  expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("four five");
});

function inPhrase(action: Record<string, unknown>) {
  return { ...command(action), usePrePhraseSnapshot: true };
}

test("a command names the hats drawn when the phrase began, not those drawn after it", async () => {
  mount(`<p id="words">alpha beta</p>`);
  const target = hatOn("beta");
  const phrase = await phraseBegins();
  // The words are relabelled in place while the person is still speaking, and the overlay draws again.
  ((document.querySelector("#words") as HTMLElement).firstChild as Text).data = "gamma delta";
  drawHats();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target })],
    noCommands,
    phrase,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toContain("moved");
});

test("a later command of the phrase still reaches its hat after the overlay drew again", async () => {
  mount(`<p>alpha beta</p><p>gamma</p>`);
  const target = hatOn("beta");
  const phrase = await phraseBegins();
  const first = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target })],
    noCommands,
    phrase,
  );
  expect(first.ran).toBe(true);
  drawHats();
  const second = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target })],
    noCommands,
    phrase,
  );
  expect(second.message).toBe("Done");
  expect(window.getSelection()?.toString()).toBe("beta");
});

test("a command that names no hat reads the words dictated a moment ago in its phrase", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  box.focus();
  drawHats();
  const phrase = await phraseBegins();
  const first = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target: lineScope })],
    noCommands,
    phrase,
  );
  expect(first.ran).toBe(true);
  box.value = "alpha beta gamma";
  const second = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "remove", target: lineScope })],
    noCommands,
    phrase,
  );
  expect(second.message).toBe("Done");
  expect(box.value).toBe("");
});

test("follow refuses a button the page relabelled between the hat and the press", async () => {
  const root = mount(`<button id="go">Save</button>`);
  let pressed = 0;
  root.querySelector("#go")?.addEventListener("click", () => {
    pressed += 1;
  });
  const target = hatOn("Save");
  const phrase = await phraseBegins();
  ((root.querySelector("#go") as HTMLElement).firstChild as Text).data = "Quit";
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "followLink", target })],
    noCommands,
    phrase,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toContain("moved");
  expect(pressed).toBe(0);
});

test("follow refuses a button relabelled with a shorter word, in words, before the flash", async () => {
  const root = mount(`<button id="go">Discard</button>`);
  let pressed = 0;
  root.querySelector("#go")?.addEventListener("click", () => {
    pressed += 1;
  });
  const target = hatOn("Discard");
  const phrase = await phraseBegins();
  ((root.querySelector("#go") as HTMLElement).firstChild as Text).data = "Keep";
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "followLink", target })],
    noCommands,
    phrase,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toContain("moved");
  expect(pressed).toBe(0);
});

test("follow refuses a button that is gone, in words", async () => {
  const root = mount(`<button id="go">Save</button><p>after</p>`);
  const target = hatOn("Save");
  const phrase = await phraseBegins();
  root.querySelector("#go")?.remove();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "followLink", target })],
    noCommands,
    phrase,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toContain("moved");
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

test("change on two words refuses before any text changes", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const target = { type: "list", elements: [hatOn("alpha"), hatOn("gamma")] };
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "clearAndSetSelection", target })],
    noCommands,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toContain("one selection");
  expect(box.value).toBe("alpha beta gamma");
});

test("chuck on a word in the card's reply leaves the cursor in the main message", async () => {
  mount(
    `<textarea id="main" data-composer-field style="width:300px">draft</textarea>` +
      `<textarea id="reply" data-composer-field style="width:300px">alpha beta gamma</textarea>`,
  );
  const main = document.querySelector("#main") as HTMLTextAreaElement;
  const reply = document.querySelector("#reply") as HTMLTextAreaElement;
  main.focus();
  main.setSelectionRange(2, 2);
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "remove", target: hatOn("beta") })],
    noCommands,
  );
  expect(answer.ran).toBe(true);
  expect(reply.value).toBe("alpha gamma");
  expect(document.activeElement).toBe(main);
  expect([main.selectionStart, main.selectionEnd]).toEqual([2, 2]);
});

test("bring from the page into the focused message box keeps the cursor in that box", async () => {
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
  expect(answer.ran).toBe(true);
  expect(document.activeElement).toBe(box);
  expect(box.value).toBe("beta");
  // The page's own selection is not put back over the box the cursor is in.
  const anchor = window.getSelection()?.anchorNode ?? null;
  expect(document.querySelector("p")?.contains(anchor)).toBe(false);
});

test("chuck on a word moves the cursor with the text after it", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  box.focus();
  box.setSelectionRange(13, 13);
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "remove", target: hatOn("beta") })],
    noCommands,
  );
  expect(answer.ran).toBe(true);
  expect(box.value).toBe("alpha gamma");
  expect([box.selectionStart, box.selectionEnd]).toEqual([8, 8]);
});

function boxEditor() {
  const editor = latestPlacement()?.editors.boxes[0];
  expect(editor, "an editor over the message box").toBeDefined();
  return editor as NonNullable<typeof editor>;
}

test("a snippet wrapped round a word keeps the word, and puts the cursor at its first placeholder", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  drawHats();
  const editor = boxEditor();
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a snippet body in Cursorless's own syntax, not a template.
  await editor.insertSnippet("[${TM_SELECTED_TEXT}${1:note}]", [new Range(0, 6, 0, 10)]);
  expect(box.value).toBe("alpha [betanote] gamma");
  expect(box.selectionStart).toBe(11);
  expect(box.selectionEnd).toBe(15);
});

test("a snippet inserts its defaults, an escaped dollar sign whole, and a choice's first option", async () => {
  mount(`<p>page</p><textarea data-composer-field style="width:300px"></textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  drawHats();
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a snippet body in Cursorless's own syntax, not a template.
  await boxEditor().insertSnippet("cost \\$5 ${1|low,high|} ${2:${3:deep}} $0", [
    new Range(0, 0, 0, 0),
  ]);
  expect(box.value).toBe("cost $5 low deep ");
});

test("a highlight stays on its word when the page scrolls", async () => {
  const root = mount(`<div id="pad" style="height:40px"></div><p>alpha beta</p>`);
  drawHats();
  const editor = latestPlacement()?.editors.page;
  await windowIde.setHighlightRanges("find", editor as never, [
    {
      type: "character",
      start: { line: 0, character: 0 },
      end: { line: 0, character: 5 },
    } as never,
  ]);
  const top = () =>
    (document.querySelector("[data-cursorless-range]") as HTMLElement).getBoundingClientRect().top;
  const before = top();
  (root.querySelector("#pad") as HTMLElement).style.height = "90px";
  drawHats();
  expect(top() - before).toBeCloseTo(50, 0);
});

test("typing early in a message keeps the hats on the later words", async () => {
  mount(
    `<textarea data-composer-field style="width:400px">alpha beta gamma delta epsilon</textarea>`,
  );
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const hatsOf = () =>
    new Map(drawHats().map((placed) => [placed.word, `${placed.style}:${placed.grapheme}`]));
  const before = hatsOf();
  box.value = `zeta ${box.value}`;
  const after = hatsOf();
  for (const word of ["beta", "gamma", "delta", "epsilon"])
    expect(after.get(word), word).toBe(before.get(word));
});

test("a message box that shows none of its text wears no hats but is still an editor", async () => {
  mount(
    `<p>page</p><div style="position:relative"><textarea data-composer-field style="width:300px">alpha beta</textarea>` +
      `<div style="position:absolute;inset:0;background:white"></div></div>`,
  );
  const boxHats = () => {
    drawHats();
    const placement = latestPlacement();
    expect(placement?.editors.boxes).toHaveLength(1);
    return placement?.hats.filter((hat) => hat.token.editor.id === placement.editors.boxes[0]?.id);
  };
  expect(boxHats()).toHaveLength(0);
  // Focused too (FORK-909): the covered box does not rank first, so its words take no hats.
  (document.querySelector("textarea") as HTMLTextAreaElement).focus();
  expect(boxHats()).toHaveLength(0);
});

test("take on a hat in a message box names its own word after words were dictated earlier in the box", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const target = hatOn("gamma");
  const phrase = await phraseBegins();
  box.value = `zero one ${box.value}`;
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target })],
    noCommands,
    phrase,
  );
  expect(answer.message).toBe("Done");
  expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("gamma");
});

test("chuck on a hat in a message box removes its own word after words were dictated earlier in the box", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const target = hatOn("gamma");
  const phrase = await phraseBegins();
  box.value = `zero one ${box.value}`;
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "remove", target })],
    noCommands,
    phrase,
  );
  expect(answer.message).toBe("Done");
  expect(box.value.trim()).toBe("zero one alpha beta");
});

test("a phrase that begins after a door edit names the hats of the placement it began with", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const gamma = hatOn("gamma");
  const alpha = hatOn("alpha");
  const first = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "remove", target: alpha })],
    noCommands,
  );
  expect(first.ran).toBe(true);
  const phrase = await phraseBegins();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target: gamma })],
    noCommands,
    phrase,
  );
  expect(answer.message).toBe("Done");
  expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("gamma");
});

test("shortening highlighted text on the page does not stop the hats", async () => {
  mount(`<p id="t">alpha beta gamma</p>`);
  drawHats();
  const editor = latestPlacement()?.editors.page;
  await windowIde.setHighlightRanges("find", editor as never, [
    {
      type: "character",
      start: { line: 0, character: 11 },
      end: { line: 0, character: 16 },
    } as never,
  ]);
  expect(document.querySelectorAll("[data-cursorless-range]").length).toBeGreaterThan(0);
  ((document.querySelector("#t") as HTMLElement).firstChild as Text).data = "alpha";
  expect(drawHats().length).toBeGreaterThan(0);
  expect(document.querySelectorAll("[data-cursorless-range]").length).toBe(0);
});

test("shortening highlighted text in a message box does not stop the hats", async () => {
  mount(`<p>page</p><textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  drawHats();
  const editor = latestPlacement()?.editors.boxes[0];
  await windowIde.setHighlightRanges("find", editor as never, [
    {
      type: "character",
      start: { line: 0, character: 11 },
      end: { line: 0, character: 16 },
    } as never,
  ]);
  expect(document.querySelectorAll("[data-cursorless-range]").length).toBeGreaterThan(0);
  box.value = "alpha";
  expect(drawHats().length).toBeGreaterThan(0);
  expect(document.querySelectorAll("[data-cursorless-range]").length).toBe(0);
});

const opensNothing = async () => ({ ran: true, message: "ok" });
const customCommand = (target: unknown) =>
  command({ name: "executeCommand", commandId: "anything", target });

test("a command that opens no box leaves the cursor in the message box it began in, whatever its hat sits in", async () => {
  mount(
    `<p>page words</p><textarea id="main" data-composer-field style="width:300px">draft text</textarea>` +
      `<textarea id="reply" data-composer-field style="width:300px">other words</textarea>`,
  );
  const main = document.querySelector("#main") as HTMLTextAreaElement;
  main.focus();
  main.setSelectionRange(2, 5);
  for (const word of ["words", "other"]) {
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [customCommand(hatOn(word))],
      opensNothing,
    );
    expect(answer.ran, word).toBe(true);
    expect(document.activeElement, word).toBe(main);
    expect([main.selectionStart, main.selectionEnd], word).toEqual([2, 5]);
  }
});

test("a command that edits at two targets and leaves a cursor on each is refused before any text changes", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const destination = {
    type: "list",
    destinations: [
      { type: "primitive", insertionMode: "to", target: hatOn("alpha") },
      { type: "primitive", insertionMode: "to", target: hatOn("gamma") },
    ],
  };
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "editNew", destination })],
    noCommands,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toContain("one selection");
  expect(box.value).toBe("alpha beta gamma");
});

test("the action of a custom command is read from its text", () => {
  expect(actionNameOf(command({ name: "insertSnippet" }))).toBe("insertSnippet");
  expect(
    actionNameOf(
      command({
        name: "parsed",
        content: "change <target1>",
        arguments: [{ type: "primitive", mark: { type: "that" } }],
      }),
    ),
  ).toBe("clearAndSetSelection");
});

test("take that on page text works in a later phrase, after the overlay drew again", async () => {
  mount(`<p>alpha beta gamma</p>`);
  const first = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "setSelection", target: hatOn("beta") })],
    noCommands,
  );
  expect(first.ran).toBe(true);
  drawHats();
  const that = await runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "setSelection",
        target: { type: "primitive", mark: { type: "that" } },
      }),
    ],
    noCommands,
  );
  expect(that.message).toBe("Done");
  expect(window.getSelection()?.toString()).toBe("beta");
});

test("a word right before typed text keeps its hat", async () => {
  mount(`<textarea data-composer-field style="width:400px">alpha beta gamma delta</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const hatsOf = () =>
    new Map(drawHats().map((placed) => [placed.word, `${placed.style}:${placed.grapheme}`]));
  const before = hatsOf();
  box.value = "alpha beta\n gamma delta";
  const after = hatsOf();
  for (const word of ["alpha", "beta", "gamma", "delta"])
    expect(after.get(word), word).toBe(before.get(word));
});

test("center line in a message box that shows none of its text is answered in words, not an error", async () => {
  mount(
    `<p>page</p><div style="position:relative"><textarea data-composer-field style="width:300px">alpha beta</textarea>` +
      `<div style="position:absolute;inset:0;background:white"></div></div>`,
  );
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  box.focus();
  drawHats();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "scrollToCenter", target: lineScope })],
    noCommands,
  );
  expect(answer.ran).toBe(true);
  expect(answer.message).toBe("Done");
});

test("a hat on the word right before text typed after it still names it in its phrase", async () => {
  mount(`<textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const target = hatOn("beta");
  const phrase = await phraseBegins();
  box.value = "alpha beta\n gamma";
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target })],
    noCommands,
    phrase,
  );
  expect(answer.message).toBe("Done");
  expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("beta");
});

test("a highlight stays on its words while another line of the page changes", async () => {
  mount(`<p id="a">alpha beta gamma</p><p id="clock">10:01</p>`);
  drawHats();
  const editor = latestPlacement()?.editors.page;
  await windowIde.setHighlightRanges("find", editor as never, [
    {
      type: "character",
      start: { line: 0, character: 6 },
      end: { line: 0, character: 10 },
    } as never,
  ]);
  const drawn = document.querySelectorAll("[data-cursorless-range]").length;
  expect(drawn).toBeGreaterThan(0);
  ((document.querySelector("#clock") as HTMLElement).firstChild as Text).data = "10:02";
  drawHats();
  expect(document.querySelectorAll("[data-cursorless-range]").length).toBe(drawn);
});

test("a command that takes focus to a button leaves it there", async () => {
  const root = mount(
    `<p>alpha beta</p><textarea data-composer-field>draft</textarea><button id="menu">Menu</button>`,
  );
  const box = root.querySelector("textarea") as HTMLTextAreaElement;
  box.focus();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [customCommand(hatOn("beta"))],
    async () => {
      root.querySelector<HTMLElement>("#menu")?.focus();
      return { ran: true, message: "ok" };
    },
  );
  expect(answer.ran).toBe(true);
  expect(document.activeElement?.id).toBe("menu");
});

test("a command that begins on a checkbox and moves nothing answers Done", async () => {
  const root = mount(`<p>alpha beta</p><input id="tick" type="checkbox" />`);
  root.querySelector<HTMLElement>("#tick")?.focus();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [customCommand(hatOn("beta"))],
    opensNothing,
  );
  expect(answer.message).toBe("Done");
});

test("a hat on a word whose next word starts with the same letters keeps naming it in its phrase", async () => {
  mount(`<textarea data-composer-field style="width:400px">alpha apple pear</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const target = hatOn("apple");
  const phrase = await phraseBegins();
  box.value = "apple pear";
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target })],
    noCommands,
    phrase,
  );
  expect(answer.message).toBe("Done");
  expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("apple");
});

test("a hat on a word typed around on both sides over two commands of one phrase still names it", async () => {
  mount(`<textarea data-composer-field style="width:400px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const alpha = hatOn("alpha");
  const beta = hatOn("beta");
  const phrase = await phraseBegins();
  box.value = "new alpha beta gamma";
  const first = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target: alpha })],
    noCommands,
    phrase,
  );
  expect(first.message).toBe("Done");
  box.value = "new alpha beta gamma end";
  const second = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target: beta })],
    noCommands,
    phrase,
  );
  expect(second.message).toBe("Done");
  expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("beta");
});

test("a hat on a word typing joined onto is dropped, not moved to part of another word", async () => {
  mount(`<textarea data-composer-field style="width:400px">beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const target = hatOn("beta");
  const phrase = await phraseBegins();
  box.value = "betamax gamma";
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target })],
    noCommands,
    phrase,
  );
  expect(answer.ran).toBe(false);
});

test("a hat on a number and a hat on its unit both name their words in a phrase with nothing typed", async () => {
  mount(`<textarea data-composer-field style="width:400px">wait 1.5s then go</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const number = hatOn("1.5");
  const unit = hatOn("s");
  const phrase = await phraseBegins();
  for (const [target, word] of [
    [number, "1.5"],
    [unit, "s"],
  ] as const) {
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [inPhrase({ name: "setSelection", target })],
      noCommands,
      phrase,
    );
    expect(answer.message, word).toBe("Done");
    expect(box.value.slice(box.selectionStart, box.selectionEnd), word).toBe(word);
  }
});

test("a hat on a word keeps its place when a word that begins with it is typed before it", async () => {
  mount(`<textarea data-composer-field style="width:400px">a test</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const target = hatOn("a");
  const phrase = await phraseBegins();
  box.value = "and a test";
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target })],
    noCommands,
    phrase,
  );
  expect(answer.message).toBe("Done");
  expect([box.selectionStart, box.selectionEnd]).toEqual([4, 5]);
});

test("a hat between the two places one command wrote in still names its word in the same phrase", async () => {
  mount(`<textarea data-composer-field style="width:400px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const alpha = hatOn("alpha");
  const beta = hatOn("beta");
  const gamma = hatOn("gamma");
  const phrase = await phraseBegins();
  const swapped = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "swapTargets", target1: alpha, target2: gamma })],
    noCommands,
    phrase,
  );
  expect(swapped.message).toBe("Done");
  expect(box.value).toBe("gamma beta alpha");
  const taken = await runCommandServerRequest(
    "cursorless.command",
    [inPhrase({ name: "setSelection", target: beta })],
    noCommands,
    phrase,
  );
  expect(taken.message).toBe("Done");
  expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("beta");
});

test("a spoken snippet insert and a snippet wrap go through the engine into the message box", async () => {
  mount(`<textarea data-composer-field style="width:400px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const inserted = await runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "insertSnippet",
        // biome-ignore lint/suspicious/noTemplateCurlyInString: a snippet body in Cursorless's own syntax, not a template.
        snippetDescription: { type: "custom", body: "<${1:tag}>" },
        destination: { type: "primitive", insertionMode: "after", target: hatOn("beta") },
      }),
    ],
    noCommands,
  );
  expect(inserted.message).toBe("Done");
  expect(box.value).toBe("alpha beta <tag> gamma");
  const wrapped = await runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "wrapWithSnippet",
        snippetDescription: {
          type: "custom",
          // biome-ignore lint/suspicious/noTemplateCurlyInString: a snippet body in Cursorless's own syntax, not a template.
          body: "(${TM_SELECTED_TEXT})",
          variableName: "TM_SELECTED_TEXT",
        },
        target: hatOn("gamma"),
      }),
    ],
    noCommands,
  );
  expect(wrapped.message).toBe("Done");
  expect(box.value).toBe("alpha beta <tag> (gamma)");
});

test("a spoken snippet insert at two targets is refused before any text changes", async () => {
  mount(`<textarea data-composer-field style="width:400px">alpha beta gamma</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "insertSnippet",
        snippetDescription: { type: "custom", body: "<$1>" },
        destination: {
          type: "list",
          destinations: [
            { type: "primitive", insertionMode: "after", target: hatOn("alpha") },
            { type: "primitive", insertionMode: "after", target: hatOn("gamma") },
          ],
        },
      }),
    ],
    noCommands,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toContain("one selection");
  expect(box.value).toBe("alpha beta gamma");
});

/**
 * Intent (FORK-860, approved part cursor-box-fallback): the door reports the
 * focused element, a cursor command in a box the engine does not edit answers
 * with a fallback, a cursor named another way is refused without a write into
 * the nearest box, and scout opens the card's find through the window's own
 * Find in this card (FORK-1080: refused in Find's words where Find is).
 */
const cursor = { type: "primitive", mark: { type: "cursor" } };
const bringBeta = () =>
  command({
    name: "replaceWithTarget",
    source: hatOn("beta"),
    destination: { type: "implicit" },
  });

function fallbackOf(answer: { value?: unknown }): unknown {
  const value = answer.value as { fallback?: unknown } | undefined;
  return value?.fallback;
}

test("the page and a message box are editors, so bring writes and answers with no fallback", async () => {
  const root = mount(
    `<div id="page" tabindex="0"></div><textarea id="msg" data-composer-field style="width:300px">alpha beta</textarea>`,
  );
  const box = root.querySelector("#msg") as HTMLTextAreaElement;
  box.setSelectionRange(10, 10);
  root.querySelector<HTMLElement>("#page")?.focus();
  const onPage = await runCommandServerRequest("cursorless.command", [bringBeta()], noCommands);
  expect(onPage.ran, onPage.message).toBe(true);
  expect(fallbackOf(onPage)).toBeUndefined();
  expect(box.value).toBe("alpha betabeta");

  // The first bring joined the source word onto itself, so the next command needs the word back.
  box.value = "alpha beta";
  const note = document.createElement("textarea");
  note.id = "note";
  note.setAttribute("data-composer-field", "");
  note.style.width = "300px";
  root.append(note);
  note.focus();
  const inNote = await runCommandServerRequest("cursorless.command", [bringBeta()], noCommands);
  expect(inNote.ran).toBe(true);
  expect(fallbackOf(inNote)).toBeUndefined();
  expect(note.value).toBe("beta");
  expect(box.value).toBe("alpha beta");

  box.value = "";
  box.focus();
  const inMessage = await runCommandServerRequest("cursorless.command", [bringBeta()], noCommands);
  expect(inMessage.ran).toBe(true);
  expect(fallbackOf(inMessage)).toBeUndefined();
  expect(box.value).toBe("beta");
});

test("a frame outside a card or panel stays an editor", async () => {
  const root = mount(
    `<iframe id="settings" tabindex="0"></iframe><textarea data-composer-field style="width:300px">alpha beta</textarea>`,
  );
  const box = root.querySelector("textarea") as HTMLTextAreaElement;
  box.setSelectionRange(10, 10);
  root.querySelector<HTMLIFrameElement>("#settings")?.focus();
  const answer = await runCommandServerRequest("cursorless.command", [bringBeta()], noCommands);
  expect(answer.ran).toBe(true);
  expect(fallbackOf(answer)).toBeUndefined();
  expect(box.value).toBe("alpha betabeta");
});

test("each other focus answers a cursor command with a fallback and writes nothing", async () => {
  const root = mount(
    `<p>alpha beta</p><textarea id="msg" data-composer-field style="width:300px">keep</textarea>` +
      `<input id="plain" style="width:200px"><textarea id="other" style="width:200px">held</textarea>` +
      `<div data-card-body><iframe id="card" tabindex="0" data-frame-mount></iframe></div>` +
      `<section data-side-panel><iframe id="panel" tabindex="0"></iframe></section>` +
      `<div id="browser" data-browser-page tabindex="0"></div>`,
  );
  const message = root.querySelector("#msg") as HTMLTextAreaElement;
  const plain = root.querySelector("#plain") as HTMLInputElement;
  const other = root.querySelector("#other") as HTMLTextAreaElement;
  const time = document.createElement("input");
  time.id = "time";
  time.type = "time";
  const when = document.createElement("input");
  when.id = "when";
  when.type = "datetime-local";
  root.append(time, when);
  const focuses: HTMLElement[] = [
    plain,
    other,
    time,
    when,
    root.querySelector("#card") as HTMLIFrameElement,
    root.querySelector("#panel") as HTMLIFrameElement,
    root.querySelector("#browser") as HTMLElement,
  ];
  const commands: { name: string; action: Record<string, unknown>; fallback: unknown }[] = [
    {
      name: "bring",
      action: {
        name: "replaceWithTarget",
        source: hatOn("beta"),
        destination: { type: "implicit" },
      },
      fallback: { action: "insert", modifiers: [], text: "beta" },
    },
    {
      name: "change this",
      action: { name: "clearAndSetSelection", target: cursor },
      fallback: { action: "clearAndSetSelection", modifiers: [] },
    },
    {
      name: "paste",
      action: { name: "pasteFromClipboard", destination: { type: "implicit" } },
      fallback: { action: "pasteFromClipboard", modifiers: [] },
    },
    {
      name: "chuck this",
      action: { name: "remove", target: { type: "implicit" } },
      fallback: { action: "remove", modifiers: [] },
    },
    {
      name: "take line",
      action: {
        name: "setSelection",
        target: {
          type: "primitive",
          modifiers: [{ type: "containingScope", scopeType: { type: "line" } }],
        },
      },
      fallback: {
        action: "setSelection",
        modifiers: [{ type: "containingScope", scopeType: { type: "line" } }],
      },
    },
    {
      name: "wrap",
      action: { name: "wrapWithPairedDelimiter", left: "(", right: ")", target: cursor },
      fallback: { action: "wrapWithPairedDelimiter", modifiers: [], left: "(", right: ")" },
    },
    {
      name: "call",
      action: { name: "callAsFunction", callee: hatOn("beta"), argument: cursor },
      fallback: { action: "callAsFunction", modifiers: [], callee: "beta" },
    },
  ];
  for (const focused of focuses) {
    for (const spoken of commands) {
      focused.focus();
      const answer = await runCommandServerRequest(
        "cursorless.command",
        [command(spoken.action)],
        noCommands,
      );
      expect(answer.ran, spoken.name).toBe(true);
      expect(fallbackOf(answer), spoken.name).toEqual(spoken.fallback);
      expect(message.value, spoken.name).toBe("keep");
      expect(plain.value, spoken.name).toBe("");
      expect(other.value, spoken.name).toBe("held");
    }
  }
});

test("bring after this, with the cursor in an empty box, is refused and writes nothing", async () => {
  const root = mount(
    `<textarea id="msg" data-composer-field style="width:300px">hello there</textarea><p>alpha beta</p><input id="find" style="width:200px">`,
  );
  const message = root.querySelector("#msg") as HTMLTextAreaElement;
  const find = root.querySelector("#find") as HTMLInputElement;
  find.focus();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "replaceWithTarget",
        source: hatOn("beta"),
        destination: {
          type: "primitive",
          insertionMode: "after",
          target: cursor,
        },
      }),
    ],
    noCommands,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toBe("Naming the cursor that way has no meaning on Infinitary's window");
  expect(message.value).toBe("hello there");
  expect(find.value).toBe("");
});

test("a checkbox, radio, button or file input stays an editor, so bring writes the page", async () => {
  const root = mount(
    `<textarea id="msg" data-composer-field style="width:300px">alpha beta</textarea>` +
      `<input id="tick" type="checkbox"><input id="pick" type="radio">` +
      `<input id="go" type="button"><input id="file" type="file">`,
  );
  const box = root.querySelector("#msg") as HTMLTextAreaElement;
  for (const id of ["tick", "pick", "go", "file"]) {
    box.value = "alpha beta";
    box.setSelectionRange(10, 10);
    root.querySelector<HTMLElement>(`#${id}`)?.focus();
    const answer = await runCommandServerRequest("cursorless.command", [bringBeta()], noCommands);
    expect(answer.ran, id).toBe(true);
    expect(fallbackOf(answer), id).toBeUndefined();
    expect(box.value, id).toBe("alpha betabeta");
  }
});

test("bring after this is refused on every focus the engine does not edit", async () => {
  const root = mount(
    `<textarea id="msg" data-composer-field style="width:300px">hello there</textarea><p>alpha beta</p>` +
      `<input id="time" type="time"><input id="when" type="datetime-local">` +
      `<div data-card-body><iframe id="card" tabindex="0"></iframe></div>` +
      `<section data-side-panel><iframe id="panel" tabindex="0"></iframe></section>` +
      `<div id="browser" data-browser-page tabindex="0"></div>`,
  );
  const message = root.querySelector("#msg") as HTMLTextAreaElement;
  const after = command({
    name: "replaceWithTarget",
    source: hatOn("beta"),
    destination: { type: "primitive", insertionMode: "after", target: cursor },
  });
  for (const id of ["time", "when", "card", "panel", "browser"]) {
    message.value = "hello there";
    root.querySelector<HTMLElement>(`#${id}`)?.focus();
    const answer = await runCommandServerRequest("cursorless.command", [after], noCommands);
    expect(answer.ran, id).toBe(false);
    expect(answer.message, id).toBe(
      "Naming the cursor that way has no meaning on Infinitary's window",
    );
    expect(message.value, id).toBe("hello there");
  }
});

test("scout runs the window's Find in this card, gives it the target's words only once it ran, and scout all runs the tasks find", async () => {
  const root = mount(
    `<p>alpha beta</p><textarea data-composer-field style="width:300px">keep</textarea>`,
  );
  const box = root.querySelector("textarea") as HTMLTextAreaElement;
  const scoutBeta = () => command({ name: "findInDocument", target: hatOn("beta") });
  // Find refused here (no window command runs in this page), so its words stay as they were.
  const refused = await runCommandServerRequest("cursorless.command", [scoutBeta()], noCommands);
  expect(refused.ran).toBe(false);
  expect(useCardFind.getState().words).toBe("");

  const asked: string[] = [];
  const scouted = await runCommandServerRequest("cursorless.command", [scoutBeta()], async (id) => {
    asked.push(id);
    return { ran: true, message: "ran" };
  });
  expect(scouted.ran).toBe(true);
  expect(asked).toEqual(["cards.find"]);
  expect(useCardFind.getState().words).toBe("beta");
  expect(box.value).toBe("keep");

  useCardFind.setState({ open: false, words: "", current: 0, total: 0, focus: 0, found: null });
  const found: string[] = [];
  const all = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "findInWorkspace", target: hatOn("beta") })],
    async (id) => {
      found.push(id);
      return { ran: true, message: "ok" };
    },
  );
  expect(all.ran).toBe(true);
  expect(found).toEqual(["panel:now/find"]);
  expect(useCardFind.getState().open).toBe(false);
  expect(box.value).toBe("keep");
});

test("a phrase that began before any hats were drawn is refused in words", async () => {
  mount(`<textarea data-composer-field style="width:400px">alpha beta gamma</textarea>`);
  const phrase = await phraseBegins();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [
      inPhrase({
        name: "setSelection",
        target: {
          type: "primitive",
          mark: { type: "decoratedSymbol", symbolColor: "default", character: "e" },
        },
      }),
    ],
    noCommands,
    phrase,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toBe("Infinitary had drawn no hats when you began speaking; say it again");
});

/**
 * Intent (FORK-860 part 1): a password box never takes typed words and writes
 * no other box, and the setting turns the fallback off, a card's frame and the
 * task browser's page included. The fallback itself is the "each other focus" test.
 */
function bringHat(hat: { style: string; grapheme: string } | undefined) {
  return {
    version: 7,
    spokenForm: "bring",
    usePrePhraseSnapshot: false,
    action: {
      name: "replaceWithTarget",
      source: takeHatTarget(hat),
      destination: { type: "implicit" },
    },
  };
}

test("bring with the cursor in a password box writes nothing, in the box or in a message box nearby", async () => {
  mount(
    `<textarea id="msg" data-composer-field style="width:300px">hello</textarea><p>alpha beta gamma</p><input id="key" type="password" style="width:200px">`,
  );
  const beta = drawHats().find((hat) => hat.word === "beta");
  (document.getElementById("key") as HTMLInputElement).focus();
  const answer = await runCommandServerRequest("cursorless.command", [bringHat(beta)], noCommands);
  expect(answer.ran).toBe(false);
  expect(answer.value).toBeUndefined();
  expect((document.getElementById("msg") as HTMLTextAreaElement).value).toBe("hello");
  expect((document.getElementById("key") as HTMLInputElement).value).toBe("");
});

test("bring with the setting off writes into no box and types nothing for Talon", async () => {
  // Under message-boxes the find box is one the engine does not write, so only the fallback could.
  applyHats({ ...DEFAULT_HATS, enabled: true, showOnStart: true, hatWrites: "message-boxes" });
  mount(
    `<textarea id="msg" data-composer-field style="width:300px">hello</textarea><p>alpha beta gamma</p><input id="find" style="width:200px">`,
  );
  const beta = drawHats().find((hat) => hat.word === "beta");
  (document.getElementById("find") as HTMLInputElement).focus();
  applyTypeAtCursor(false);
  const answer = await runCommandServerRequest("cursorless.command", [bringHat(beta)], noCommands);
  expect(answer.ran).toBe(false);
  expect(answer.value).toBeUndefined();
  expect((document.getElementById("msg") as HTMLTextAreaElement).value).toBe("hello");
  expect((document.getElementById("find") as HTMLInputElement).value).toBe("");
});

/**
 * Intent (FORK-860, approved part empty-box-hats, beside part 1's switch): under
 * every-box, the default, bring at the cursor in a plain box with the switch off
 * is the engine's own write there, and nothing is handed to Talon to type.
 */
test("bring with the setting off under every-box writes at the cursor in a plain box itself", async () => {
  mount(
    `<textarea id="msg" data-composer-field style="width:300px">hello</textarea><p>alpha beta gamma</p><input id="find" style="width:200px">`,
  );
  const beta = drawHats().find((hat) => hat.word === "beta");
  (document.getElementById("find") as HTMLInputElement).focus();
  applyTypeAtCursor(false);
  const answer = await runCommandServerRequest("cursorless.command", [bringHat(beta)], noCommands);
  expect(answer.ran, answer.message).toBe(true);
  expect(fallbackOf(answer)).toBeUndefined();
  expect((document.getElementById("find") as HTMLInputElement).value).toBe("beta");
  expect((document.getElementById("msg") as HTMLTextAreaElement).value).toBe("hello");
});

test.each([
  [
    "a card's frame",
    `<div data-card-body><iframe id="spot" style="width:200px;height:40px"></iframe></div>`,
  ],
  [
    "the task browser's page",
    `<div id="spot" tabindex="0" data-browser-page data-browser-input="captain">page</div>`,
  ],
])(
  "bring with the setting off and the cursor in %s writes into no message box",
  async (_name, spot) => {
    mount(
      `<textarea id="msg" data-composer-field style="width:300px">hello</textarea><p>alpha beta gamma</p>${spot}`,
    );
    const beta = drawHats().find((hat) => hat.word === "beta");
    (document.getElementById("spot") as HTMLElement).focus();
    applyTypeAtCursor(false);
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [bringHat(beta)],
      noCommands,
    );
    expect(answer.ran).toBe(false);
    expect((document.getElementById("msg") as HTMLTextAreaElement).value).toBe("hello");
  },
);
/**
 * Intent (FORK-909, the captain: crown, center and bottom as in Cursorless, "crown jury ... will move the
 * screens area to the ... J token"): on a word of the window's own text in a list that scrolls, the word
 * itself, not its paragraph's first line, goes to the top, middle and bottom of what the list shows, less
 * the reading margin the window keeps: the --space-6 token, 32 pixels on this list.
 */
test("crown, center and bottom put a word of a long paragraph at the top, middle and bottom of its list", async () => {
  const words = Array.from({ length: 25 }, (_, n) => `word${n}`).join(" ");
  mount(
    `<div id="list" style="height:300px;overflow:auto;width:400px;--space-6:32px"><div style="height:400px">space</div>` +
      `<p id="long">${words} jury ${words}</p><div style="height:900px">more</div></div>`,
  );
  const list = document.getElementById("list") as HTMLElement;
  const sight = () => list.getBoundingClientRect().top + list.clientTop;
  const jury = () => {
    const text = document.getElementById("long")?.firstChild as Text;
    const range = document.createRange();
    const start = text.data.indexOf("jury");
    range.setStart(text, start);
    range.setEnd(text, start + 4);
    const box = range.getBoundingClientRect();
    return { top: box.top, middle: (box.top + box.bottom) / 2, bottom: box.bottom };
  };
  // The line jury wraps onto, and each line's height, follow the system's monospace font (Linux's
  // draws taller lines than a Mac's), so the word starts measured into the middle of the list, whole
  // in sight and wearing a hat on every system, with room to scroll either way.
  list.scrollTop += jury().middle - (sight() + 150);
  for (const [name, edge, place] of [
    ["scrollToTop", "top", 32],
    ["scrollToCenter", "middle", 150],
    ["scrollToBottom", "bottom", 300 - 32],
  ] as const) {
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [command({ name, target: hatOn("jury") })],
      noCommands,
    );
    expect(answer.message).toBe("Done");
    expect(Math.abs(jury()[edge] - (sight() + place))).toBeLessThanOrEqual(1);
  }
});

/**
 * Intent (FORK-860, approved part empty-box-hats): an empty text box wears one
 * hat that names the box itself, so `take <hat>` puts the cursor there; its
 * words are never text; `bring air to <hat>` writes only in a message, note
 * or card box under the answer message-boxes, in any non-secret box under
 * every-box (the default), and the refusal names the two steps.
 */
function hatOnBox(id: string) {
  const hat = drawHats().find((placed) => placed.line.field?.id === id);
  expect(hat, `a hat on the box ${id}`).toBeDefined();
  return { hat, mark: takeHatTarget(hat) };
}

const takeBox = (id: string) => command({ name: "setSelection", target: hatOnBox(id).mark });

test("take on an empty box's hat puts the cursor in the box", async () => {
  const root = mount(
    `<p>alpha beta</p><input id="find" placeholder="Search messages" style="width:200px">` +
      `<textarea id="note" placeholder="Add a note" style="width:200px"></textarea>`,
  );
  const find = root.querySelector("#find") as HTMLInputElement;
  const { hat } = hatOnBox("find");
  expect(hat?.word).toBe("");
  expect(hat?.line.text).toBe("Search messages");
  // One hat for the box, over a letter of the first word of its hint.
  expect(drawHats().filter((placed) => placed.line.field?.id === "find")).toHaveLength(1);
  expect("search".includes(hat?.grapheme ?? "!")).toBe(true);
  const answer = await runCommandServerRequest("cursorless.command", [takeBox("find")], noCommands);
  expect(answer.ran, answer.message).toBe(true);
  expect(document.activeElement).toBe(find);
  expect(find.selectionStart).toBe(0);
  expect(find.value).toBe("");
});

test("follow on an empty box's hat puts the cursor in the box, as take does", async () => {
  const root = mount(
    `<p>alpha beta</p><button id="other">Other</button><input id="find" placeholder="Search messages" style="width:200px">`,
  );
  root.querySelector<HTMLButtonElement>("#other")?.focus();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "followLink", target: hatOnBox("find").mark })],
    noCommands,
  );
  expect(answer.ran, answer.message).toBe(true);
  expect(document.activeElement).toBe(root.querySelector("#find"));
});

test("copy of an empty box's hat copies nothing, as a hint is never text", async () => {
  const root = mount(`<input id="find" placeholder="Search messages" style="width:200px">`);
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "copyToClipboard", target: hatOnBox("find").mark })],
    noCommands,
  );
  expect(answer.ran, answer.message).toBe(true);
  expect(write).not.toHaveBeenCalled();
  expect(root.querySelector<HTMLInputElement>("#find")?.value).toBe("");
  write.mockRestore();
});

test("bring air to an empty message box's hat writes in it, and under message-boxes a plain box's hat refuses in two steps", async () => {
  applyHats({ ...DEFAULT_HATS, enabled: true, showOnStart: true, hatWrites: "message-boxes" });
  const root = mount(
    `<p>alpha beta</p><textarea id="msg" data-composer-field placeholder="Message" style="width:200px"></textarea>` +
      `<input id="plain" placeholder="Filter files" style="width:200px">`,
  );
  const message = root.querySelector("#msg") as HTMLTextAreaElement;
  const plain = root.querySelector("#plain") as HTMLInputElement;
  const bring = (id: string) =>
    command({
      name: "replaceWithTarget",
      source: hatOn("beta"),
      destination: {
        type: "primitive",
        insertionMode: "to",
        target: hatOnBox(id).mark,
      },
    });
  const written = await runCommandServerRequest("cursorless.command", [bring("msg")], noCommands);
  expect(written.ran, written.message).toBe(true);
  expect(message.value).toBe("beta");

  const refused = await runCommandServerRequest("cursorless.command", [bring("plain")], noCommands);
  expect(refused.ran).toBe(false);
  expect(refused.message).toContain("take");
  expect(refused.message).toContain("bring air");
  expect(plain.value).toBe("");
});

test("every-box widens the write to a plain box but never a secret one", async () => {
  applyHats({ ...DEFAULT_HATS, enabled: true, showOnStart: true, hatWrites: "every-box" });
  const root = mount(
    `<p>alpha beta</p><input id="plain" placeholder="Filter files" style="width:200px">` +
      `<input id="secret" type="password" placeholder="Passphrase" style="width:200px">`,
  );
  const plain = root.querySelector("#plain") as HTMLInputElement;
  const secret = root.querySelector("#secret") as HTMLInputElement;
  const bring = (id: string) =>
    command({
      name: "replaceWithTarget",
      source: hatOn("beta"),
      destination: { type: "primitive", insertionMode: "to", target: hatOnBox(id).mark },
    });
  const written = await runCommandServerRequest("cursorless.command", [bring("plain")], noCommands);
  expect(written.ran, written.message).toBe(true);
  expect(plain.value).toBe("beta");

  const refused = await runCommandServerRequest(
    "cursorless.command",
    [bring("secret")],
    noCommands,
  );
  expect(refused.ran).toBe(false);
  expect(refused.message).toContain("secret");
  expect(secret.value).toBe("");
  // A secret box still takes the cursor.
  const taken = await runCommandServerRequest(
    "cursorless.command",
    [takeBox("secret")],
    noCommands,
  );
  expect(taken.ran, taken.message).toBe(true);
  expect(document.activeElement).toBe(secret);
});

test("take then bring air types in a plain box through the fallback, as the two steps say", async () => {
  const root = mount(
    `<p>alpha beta</p><input id="plain" placeholder="Filter files" style="width:200px">`,
  );
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [takeBox("plain")],
    noCommands,
  );
  expect(answer.ran, answer.message).toBe(true);
  const plain = root.querySelector("#plain") as HTMLInputElement;
  expect(document.activeElement).toBe(plain);
  const bring = await runCommandServerRequest(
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
  expect(fallbackOf(bring)).toEqual({ action: "insert", modifiers: [], text: "beta" });
  expect(plain.value).toBe("");
});

test("an empty box is never the nearest editor while focus sits on a button", async () => {
  const root = mount(
    `<button id="tab" aria-label="Tab" style="width:20px;height:20px"></button><input id="plain" placeholder="Filter files" style="width:200px"><p style="margin-top:400px">alpha beta</p>`,
  );
  root.querySelector<HTMLButtonElement>("#tab")?.focus();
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
  // The read-only paragraph is the nearest editor, so the command is refused there.
  expect(answer.ran).toBe(false);
  expect(root.querySelector<HTMLInputElement>("#plain")?.value).toBe("");
});
