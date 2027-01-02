import * as m from "@shared/i18n/messages.generated";
import type { PanelCommand, ShellCommandId } from "@shared/keyboard";
import { keymapSnapshot, presetKeymap } from "@shared/keymap";
import { expect } from "vitest";
import { page, userEvent } from "vitest/browser";
import { editorsOver } from "../../src/renderer/src/hats/hatAllocator";
import { readFrameLines } from "../../src/renderer/src/hats/hatFrames";
import { type HatLine, scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { ANNOTATION_TITLE } from "../fixtures/cardAnnotations";
import { type Answers, type FakeBridge, fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { bodyDrawn, inCardBody, inShown, pickFromCardMenu, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Picking words in a card by keys, Vim's visual mode (INF-9001's approved
 * plan; docs/keyboard.md, "Selecting words by keys"). The real window shows
 * the saved annotation example in its real sandboxed body and bridge; the
 * command arrives as main sends a resolved key, and every other key is a
 * trusted press into the focused body. Its first paragraph reads "A change
 * the queue sent back showed as a plain failed check."
 */

export const selected = (title = ANNOTATION_TITLE) =>
  inCardBody(title, () => window.getSelection()?.toString() ?? "");
export const caretDrawn = () =>
  inCardBody(ANNOTATION_TITLE, () => document.querySelector("[data-inf-visual-caret]") !== null);
export const cursorDrawn = (title = ANNOTATION_TITLE) =>
  inCardBody(title, () => document.querySelector("[data-inf-cursor]") !== null);
export const cursorChar = (title = ANNOTATION_TITLE) =>
  inCardBody(title, () => document.querySelector("[data-inf-cursor]")?.textContent ?? "");
export const strip = () => document.querySelector("[data-visual-keys]");

/**
 * The window's editor over the body's real read, as the Talon door reads it
 * for each command: `page` is the editor of `frame`'s page, or of a block of
 * code in it, that holds `words`, `pageLines` its lines, `line` and
 * `from`..`to` where `words` first sit in them, and `next` the first later
 * non-blank line (-1 when none).
 */
export async function placeWords(words: string, frame: HTMLIFrameElement) {
  // The body's first read can come back before its words are laid out, so the read is taken until it holds them.
  const holds = (one: HatLine) => one.inFrame?.frame === frame && one.text.includes(words);
  let read: HatLine[] = [];
  await expect
    .poll(async () => {
      read = await readFrameLines(null);
      return read.some(holds);
    })
    .toBe(true);
  const scan = scanHatLines();
  try {
    const all = [...scan.lines, ...read];
    const editors = editorsOver(all, { x: 0, y: 0 });
    const page = [...(editors.frames ?? []), ...(editors.code ?? [])].find((editor) =>
      editor.lines.some(holds),
    );
    if (!page) throw new Error("no editor holds the words");
    const pageLines = page.lines;
    const line = pageLines.findIndex(holds);
    const from = (pageLines[line]?.text ?? "").indexOf(words);
    const next = pageLines.findIndex((one, index) => index > line && one.text.trim() !== "");
    return {
      page,
      code: editors.code ?? [],
      line,
      from,
      to: from + words.length,
      next,
      pageLines,
    };
  } finally {
    scan.release();
  }
}

/** The seeded home's window under the Vim keys (or the Emacs keys), its card's body still to draw; `input` is the seed's (`seededHome`). */
export async function openVimWindow(
  input?: unknown,
  preset: "vim" | "emacs" = "vim",
): Promise<{ bridge: FakeBridge; home: Answers }> {
  const home = await seededHome(input);
  const bridge = fakeBridge(home);
  const vim = { saved: presetKeymap(preset), unreadable: false };
  bridge.answer("inf:keyboard:keymap", keymapSnapshot(vim, 1));
  // The window tells main its panels' commands and installs the keys main answers.
  bridge.answer("inf:keyboard:panels", (panels) =>
    keymapSnapshot(vim, 1, panels as PanelCommand[]),
  );
  await openSize();
  await openWindow(bridge);
  return { bridge, home };
}

/** `openVimWindow`, once its card titled `title` has drawn its body. */
export async function vimWindow(
  title = ANNOTATION_TITLE,
  input?: unknown,
  preset: "vim" | "emacs" = "vim",
): Promise<{ bridge: FakeBridge; frame: HTMLIFrameElement; home: Answers }> {
  const opened = await openVimWindow(input, preset);
  const frame = await bodyDrawn(title);
  await stageAtRest();
  return { ...opened, frame };
}

export const command = (bridge: FakeBridge, id: ShellCommandId) =>
  bridge.push("inf:keyboard:command", { command: id });

/** Find in this card with `words`, Enter leaving the field for the card as Vim's / does. */
export async function findWords(words: string): Promise<void> {
  await pickFromCardMenu(m.uiCardFind());
  const field = page.getByRole("textbox", { name: m.uiCardFindField(), exact: true });
  await userEvent.fill(field, words);
  await expect.poll(() => inShown("[data-card-find-count]").textContent).not.toBe("");
}

/** Steps the find field's current match to the body's first, from the title's. */
export async function toBodyMatch(title = ANNOTATION_TITLE): Promise<void> {
  await expect
    .poll(() => inCardBody(title, () => CSS.highlights.get("inf-find-current")?.size))
    .toBe(1);
}
