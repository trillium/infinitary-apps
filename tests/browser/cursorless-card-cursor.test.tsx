import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { Selection } from "../../src/renderer/src/cursorless/lib-common/index";
import type { SetSelectionsOpts } from "../../src/renderer/src/cursorless/lib-common/types/TextEditor";
import { editorsOver } from "../../src/renderer/src/hats/hatAllocator";
import { readFrameLines } from "../../src/renderer/src/hats/hatFrames";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { NO_CARET_WORDS } from "../../src/renderer/src/hats/windowEditor";
import { caretDrawn, cursorChar, cursorDrawn, selected, vimWindow } from "./cardVisual";

/**
 * Intent (FORK-1321's approved plan, part 1): a Cursorless take, pre or post
 * on words of the shown card's body starts the card's own visual mode or
 * cursor, so the preset's keys carry on from it and one mark shows. The real
 * window shows the annotation example in its real body and bridge, and the
 * take is played as the door plays it: the window's editors over the page's
 * real read, then SetSelection's call (`focusEditor` with `highlightWord`).
 * Its first paragraph reads "A change the queue sent back showed as a plain
 * failed check."
 */

const SET = { focusEditor: true } as const;
/** What SetSelection passes for a take, and for a pre or post. */
const TAKE = { ...SET, highlightWord: false } as const;
const HIGHLIGHT = { ...SET, highlightWord: true } as const;

/** The window's editor over the body's real read, and the place of `words` in it. */
async function place(words: string, frame: HTMLIFrameElement) {
  const lines = await readFrameLines(null);
  const scan = scanHatLines();
  try {
    const all = [...scan.lines, ...lines];
    const editors = editorsOver(all, { x: 0, y: 0 });
    const pageLines = all.filter((line) => !line.field);
    const line = pageLines.findIndex(
      (one) => one.inFrame?.frame === frame && one.text.includes(words),
    );
    expect(line).toBeGreaterThanOrEqual(0);
    const text = pageLines[line]?.text ?? "";
    const from = text.indexOf(words);
    if (!editors.page) throw new Error("no page editor");
    return { page: editors.page, line, from, to: from + words.length, length: text.length };
  } finally {
    scan.release();
  }
}

test("a take on card words starts visual mode, replaces any mark, and pre and post put the cursor", async () => {
  const { frame } = await vimWindow();
  // The door reads the page again for each command, so each step does.
  const selectWords = async (
    words: string,
    edge: "word" | "pre" | "post",
    opts: SetSelectionsOpts = HIGHLIGHT,
  ) => {
    const { page, line, from, to } = await place(words, frame);
    const [start, end] = edge === "word" ? [from, to] : edge === "pre" ? [from, from] : [to, to];
    await page.setSelections([new Selection(line, start, line, end)], opts);
  };

  // A take starts visual mode on the word, and e carries on from it.
  await selectWords("queue", "word", TAKE);
  await expect.poll(caretDrawn).toBe(true);
  await expect.poll(selected).toBe("queue");
  await userEvent.keyboard("e");
  await expect.poll(selected).toBe("queue sent");

  // Escape lands on the cursor; a take while it shows leaves one mark.
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => cursorDrawn()).toBe(true);
  await selectWords("queue", "word", TAKE);
  await expect.poll(caretDrawn).toBe(true);
  await expect.poll(() => cursorDrawn()).toBe(false);
  await expect.poll(selected).toBe("queue");

  // Pre puts the cursor on the word's first character, post on the character after it, and on the last one when the word ends its block.
  await selectWords("queue", "pre");
  await expect.poll(() => cursorChar()).toBe("q");
  expect(await caretDrawn()).toBe(false);
  await selectWords("queue", "post");
  await expect.poll(() => cursorChar()).toBe(" ");
  await selectWords("check.", "post");
  await expect.poll(() => cursorChar()).toBe(".");

  // A collapsed selection no Cursorless take, pre or post asked for keeps today's refusal.
  await expect(selectWords("queue", "pre", SET)).rejects.toThrow(NO_CARET_WORDS);

  // A take over two lines of the body is one visual selection.
  const lines = await readFrameLines(null);
  const scan = scanHatLines();
  try {
    const all = [...scan.lines, ...lines];
    const editors = editorsOver(all, { x: 0, y: 0 });
    const pageLines = all.filter((one) => !one.field);
    const at = pageLines.findIndex(
      (one) => one.inFrame?.frame === frame && one.text.includes("queue"),
    );
    const next = pageLines.findIndex(
      (one, index) => index > at && one.inFrame?.frame === frame && one.text.trim() !== "",
    );
    expect(next).toBeGreaterThan(at);
    const start = (pageLines[at]?.text ?? "").indexOf("queue");
    await editors.page?.setSelections([new Selection(at, start, next, 3)], {
      ...SET,
      highlightWord: false,
    });
    await expect.poll(caretDrawn).toBe(true);
    await expect.poll(() => cursorDrawn()).toBe(false);
    await expect.poll(selected).toContain("queue");
    expect(await selected()).toContain((pageLines[next]?.text ?? "").slice(0, 3));
  } finally {
    scan.release();
  }
});
