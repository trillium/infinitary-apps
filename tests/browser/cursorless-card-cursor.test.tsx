import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { Selection } from "../../src/renderer/src/cursorless/lib-common/index";
import type { SetSelectionsOpts } from "../../src/renderer/src/cursorless/lib-common/types/TextEditor";
import { NO_CARET_WORDS } from "../../src/renderer/src/hats/windowEditor";
import { ANNOTATION_TITLE } from "../fixtures/cardAnnotations";
import { caretDrawn, cursorChar, cursorDrawn, placeWords, selected, vimWindow } from "./cardVisual";
import { inCardBody } from "./stack";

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

test("a take on card words starts visual mode, replaces any mark, and pre and post put the cursor", async () => {
  const { frame } = await vimWindow();
  // The door reads the page again for each command, so each step does.
  const selectWords = async (
    words: string,
    edge: "word" | "pre" | "post",
    opts: SetSelectionsOpts = HIGHLIGHT,
  ) => {
    const { page, line, from, to } = await placeWords(words, frame);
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

  // A word before a line break, or at the end of a source line, takes post on its last character, or on the space the source line shows.
  await inCardBody(ANNOTATION_TITLE, () => {
    const added = document.createElement("p");
    added.innerHTML = "Hold the brake<br>then the tail\nlands softly.";
    document.body.append(added);
  });
  await selectWords("brake", "post");
  await expect.poll(() => cursorChar()).toBe("e");
  await selectWords("tail", "post");
  await expect.poll(() => cursorChar()).toBe(" ");

  // A collapsed selection no Cursorless take, pre or post asked for keeps today's refusal.
  await expect(selectWords("queue", "pre", SET)).rejects.toThrow(NO_CARET_WORDS());

  // A take over two lines of the body is one visual selection.
  const { page, line, from, next, pageLines } = await placeWords("queue", frame);
  expect(next).toBeGreaterThan(line);
  await page.setSelections([new Selection(line, from, next, 3)], TAKE);
  await expect.poll(caretDrawn).toBe(true);
  await expect.poll(() => cursorDrawn()).toBe(false);
  await expect.poll(selected).toContain("queue");
  expect(await selected()).toContain((pageLines[next]?.text ?? "").slice(0, 3));

  // A take over two lines of a block of code, put first so both lines are in view, is one visual selection too, where the page's own block take would leave a selection no key moves.
  await inCardBody(ANNOTATION_TITLE, () => {
    const added = document.createElement("pre");
    added.innerHTML =
      '<code class="language-ts">function seal(order) {\n  return order.sent;\n}</code>';
    document.body.prepend(added);
  });
  // A block of code is an editor of its own, whose lines are the block's.
  const { code } = await placeWords("function seal", frame);
  expect(code).toHaveLength(1);
  await code[0]?.setSelections([new Selection(0, 0, 1, 8)], TAKE);
  await expect.poll(caretDrawn).toBe(true);
  await expect.poll(selected).toBe("function seal(order) {\n  return");
  await userEvent.keyboard("e");
  await expect.poll(selected).toContain("order");
});
