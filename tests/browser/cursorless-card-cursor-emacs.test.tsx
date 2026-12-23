import { expect, test } from "vitest";
import { Selection } from "../../src/renderer/src/cursorless/lib-common/index";
import { placeWords, selected, vimWindow } from "./cardVisual";

/**
 * Intent (FORK-1321's approved plan, part 1): under the Emacs preset a take on
 * words of the shown card's body starts the same visual selection, which the
 * Ctrl-F move main resolves (ArrowRight) extends. The real
 * window shows the annotation example in its real body and bridge, and the
 * take is played as the door plays it: the window's editors over the page's
 * real read, then SetSelection's call (`focusEditor` with `highlightWord`).
 * Its first paragraph reads "A change the queue sent back showed as a plain
 * failed check."
 */

const SET = { focusEditor: true } as const;

test("Emacs: a take starts the same selection and Ctrl-F's move extends it", async () => {
  const { bridge, frame } = await vimWindow(undefined, undefined, "emacs");
  const { page, line, from, to } = await placeWords("queue", frame);
  await page.setSelections([new Selection(line, from, line, to)], { ...SET, highlightWord: false });
  await expect.poll(selected).toBe("queue");
  bridge.push("inf:keyboard:move", { key: "ArrowRight", frame: frame.name });
  await expect.poll(selected).toBe("queue ");
});
