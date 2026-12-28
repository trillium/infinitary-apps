import type { PanelProps } from "@infinitary/contracts";
import type { SpokenFormsAnswer } from "@shared/cursorlessWords";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import CursorlessCheatsheet from "../../src/panels/cursorless/cards/cheatsheet";
import { presentCheatsheet } from "../../src/renderer/src/hats/cheatsheetWords";

// The card's build reads its stylesheet as text (src/panels/stylesheet.d.ts); these tests read words, not layout.
vi.mock("../../src/panels/cursorless/panel.css", () => ({ default: "" }));

/**
 * Intent (FORK-1762's goal): when the Cursorless cheatsheet shows the person's
 * own Talon words, its Notes name the refused snippet action by their own word,
 * and keep "Snip make" when it shows Cursorless's words.
 *
 * Layer: the card component in a page, its `cursorless.cheatsheet` read answered
 * with what the window's own presenter makes of the computer's answer about the
 * Talon file, as the window answers it.
 * Data: the entries the captain's own Talon file renames, typed from it; it
 * names the snippet action "snippet make".
 */
const CAPTAINS_FILE: SpokenFormsAnswer = {
  status: "read",
  entries: [
    { type: "simpleScopeTypeType", id: "character", spokenForms: ["car"] },
    { type: "simpleScopeTypeType", id: "word", spokenForms: ["word"] },
    { type: "action", id: "insertSnippet", spokenForms: ["snippet"] },
    { type: "action", id: "generateSnippet", spokenForms: ["snippet make"] },
  ],
};

let mounted: { host: HTMLElement; root: Root } | null = null;

afterEach(() => {
  mounted?.root.unmount();
  mounted?.host.remove();
  mounted = null;
});

function mount(answer: SpokenFormsAnswer): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  mounted = { host, root };
  const props = {
    card: null,
    reads: {
      subscribe: (name: string, ...rest: unknown[]) => {
        const listener = rest.find((each) => typeof each === "function") as (v: unknown) => void;
        if (name === "cursorless.cheatsheet")
          queueMicrotask(() => listener(presentCheatsheet(answer)));
        return () => {};
      },
    },
  } as unknown as PanelProps;
  flushSync(() => root.render(<CursorlessCheatsheet {...props} />));
  return host;
}

const subtitle = (host: HTMLElement) => host.querySelector(".fm-cheatsheet-subtitle")?.textContent;
const notes = (host: HTMLElement) =>
  [...host.querySelectorAll(".fm-cheatsheet-notes li")].map((note) => note.textContent);

test("the Notes name the snippet action by the person's own Talon word", async () => {
  const host = mount(CAPTAINS_FILE);
  await expect.poll(() => subtitle(host)).toContain("in your own Talon words");
  expect(notes(host)).toContain("Snippet make is refused here.");
  expect(notes(host)).not.toContain("Snip make is refused here.");
});

test("with Cursorless's own words the Notes keep Snip make", async () => {
  for (const [answer, said] of [
    [{ status: "missing" }, "no Talon file of your own words yet"],
    [{ status: "unreadable" }, "could not be read"],
  ] as const) {
    const host = mount(answer);
    await expect.poll(() => subtitle(host)).toContain(said);
    expect(notes(host)).toContain("Snip make is refused here.");
    mounted?.root.unmount();
    host.remove();
    mounted = null;
  }
});

/**
 * Intent (FORK-1765's goal): when the page shows the person's own Talon words,
 * the first note (append, indent, dedent, rename, extract, break point and git)
 * and the message box note (chuck, change, bring, swap and move) name each
 * action by the person's word; with Cursorless's words, or a file that keeps
 * them as the captain's does, both read as they always have.
 */
const actionsFile = (forms: Record<string, string[]>): SpokenFormsAnswer => ({
  status: "read",
  entries: Object.entries(forms).map(([id, spokenForms]) => ({ type: "action", id, spokenForms })),
});

const boxNote = (host: HTMLElement) =>
  [...host.querySelectorAll("section.fm-cheatsheet-block")]
    .find((block) => block.querySelector("h2")?.textContent === "Actions in a message box")
    ?.querySelector(".fm-cheatsheet-note")?.textContent;

const STOCK_NOTE_1 =
  "Append, indent, dedent, rename, extract, break point and git have no meaning on this window, so it refuses them by name.";
const STOCK_BOX_NOTE =
  "Write, so they work in a message box and, for chuck, change, bring, swap and move, in a card's text box. With the cursor in another text box, Talon types the command there. Snippets work only in a message box.";

test("the notes name each refused and card text box action by the person's own word", async () => {
  const host = mount(
    actionsFile({
      addSelection: ["add"],
      outdentLine: ["outdent"],
      toggleLineBreakpoint: ["breakpoint"],
      gitAccept: ["get accept"],
      gitRevert: ["get revert"],
      gitStage: ["get stage"],
      gitUnstage: ["get unstage"],
      remove: ["delete"],
      replaceWithTarget: ["fetch"],
      swapTargets: ["switch"],
    }),
  );
  await expect.poll(() => subtitle(host)).toContain("in your own Talon words");
  expect(notes(host)[0]).toBe(
    "Add, indent, outdent, rename, extract, breakpoint and get have no meaning on this window, so it refuses them by name.",
  );
  expect(boxNote(host)).toBe(
    "Write, so they work in a message box and, for delete, change, fetch, switch and move, in a card's text box. With the cursor in another text box, Talon types the command there. Snippets work only in a message box.",
  );
});

test("Cursorless's words, and a file that keeps them, keep both notes as they were", async () => {
  for (const [answer, said] of [
    [{ status: "missing" }, "no Talon file of your own words yet"],
    [{ status: "unreadable" }, "could not be read"],
    [CAPTAINS_FILE, "in your own Talon words"],
  ] as const) {
    const host = mount(answer);
    await expect.poll(() => subtitle(host)).toContain(said);
    expect(notes(host)[0]).toBe(STOCK_NOTE_1);
    expect(boxNote(host)).toBe(STOCK_BOX_NOTE);
    mounted?.root.unmount();
    host.remove();
    mounted = null;
  }
});

test("an action the file gives no words leaves the notes, and git splits when its words do", async () => {
  const host = mount(
    actionsFile({
      rename: [],
      gitStage: [],
      gitUnstage: ["unstage"],
      remove: [],
      clearAndSetSelection: [],
      replaceWithTarget: [],
      swapTargets: [],
      moveToTarget: [],
    }),
  );
  await expect.poll(() => subtitle(host)).toContain("in your own Talon words");
  expect(notes(host)[0]).toBe(
    "Append, indent, dedent, extract, break point, git accept, git revert and unstage have no meaning on this window, so it refuses them by name.",
  );
  expect(boxNote(host)).toBe(
    "Write, so they work in a message box. With the cursor in another text box, Talon types the command there. Snippets work only in a message box.",
  );
});

test("one refused action left is named in a sentence of its own", async () => {
  const host = mount(
    actionsFile({
      addSelection: [],
      indentLine: [],
      outdentLine: [],
      extractVariable: [],
      toggleLineBreakpoint: [],
      gitAccept: [],
      gitRevert: [],
      gitStage: [],
      gitUnstage: [],
    }),
  );
  await expect.poll(() => subtitle(host)).toContain("in your own Talon words");
  expect(notes(host)[0]).toBe("Rename has no meaning on this window, so it refuses it by name.");
});
