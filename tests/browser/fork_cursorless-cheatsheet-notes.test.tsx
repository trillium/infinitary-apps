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
