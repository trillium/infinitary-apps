import { expect, test } from "vitest";
import { Selection } from "../../src/renderer/src/cursorless/lib-common/index";
import { NO_CARET_WORDS } from "../../src/renderer/src/hats/windowEditor";
import { caretDrawn, placeWords, selected, vimWindow } from "./cardVisual";

/**
 * Intent (FORK-1321's approved plan, part 1): with Settings → Keyboard →
 * Cursorless uses the card cursor off, a take keeps today's page selection and
 * pre on read-only words is refused. The real
 * window shows the annotation example in its real body and bridge, and the
 * take is played as the door plays it: the window's editors over the page's
 * real read, then SetSelection's call (`focusEditor` with `highlightWord`).
 * Its first paragraph reads "A change the queue sent back showed as a plain
 * failed check."
 */

const SET = { focusEditor: true } as const;

test("with the switch off a take leaves the page selection and pre refuses, as before", async () => {
  const { frame } = await vimWindow();
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.setState({ cursorlessCardCursor: false });
  const { page, line, from, to } = await placeWords("queue", frame);
  await page.setSelections([new Selection(line, from, line, to)], { ...SET, highlightWord: false });
  await expect.poll(selected).toBe("queue");
  expect(await caretDrawn()).toBe(false);
  await expect(
    page.setSelections([new Selection(line, from, line, from)], { ...SET, highlightWord: true }),
  ).rejects.toThrow(NO_CARET_WORDS());
});
