import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { answerWindowRun } from "../../src/renderer/src/app/shellCommands";
import { useShellStore } from "../../src/renderer/src/app/store";
import { Range, Selection } from "../../src/renderer/src/cursorless/lib-common/index";
import { setActionRunner } from "../../src/renderer/src/hats/hatActionMap";
import { ANNOTATION_TITLE } from "../fixtures/cardAnnotations";
import { command, cursorDrawn, placeWords, vimWindow } from "./cardVisual";
import { inCardBody } from "./stack";

/**
 * Intent (the approved action map): Cursorless's comment is Annotate on the
 * target with the caret in the note box, and reference points at the target's
 * part in the next reply. Both are played on the real window's card body, over
 * the page's real read, since only that page holds Point at, the cursor and the
 * selection they meet. Its first paragraph reads "A change the queue sent back
 * showed as a plain failed check."
 */

const lit = () =>
  inCardBody(ANNOTATION_TITLE, () =>
    Array.from(CSS.highlights.get("inf-point") ?? [], (range) => String(range)),
  );
const inNoteBox = () => document.activeElement?.closest(".inf-annotation-popover") != null;

async function words(text: string, frame: HTMLIFrameElement) {
  const { page, line, from, to } = await placeWords(text, frame);
  return { page, range: new Range(line, from, line, to), line, from };
}

test("comment over the card cursor keeps the words lit, and reference picks its word", async () => {
  const { bridge, frame } = await vimWindow();
  setActionRunner(async (id) => {
    const answer = await answerWindowRun({ kind: "run", command: id });
    if (!("ran" in answer)) throw new Error(`${id} was not run`);
    return answer;
  });

  // A pre leaves the card cursor showing on another word.
  const at = await words("queue", frame);
  await at.page.setSelections([new Selection(at.line, at.from, at.line, at.from)], {
    focusEditor: true,
    highlightWord: true,
  });
  await expect.poll(() => cursorDrawn()).toBe(true);
  const commented = await words("sent", frame);
  await commented.page.toggleLineComment([commented.range]);
  await expect.poll(inNoteBox).toBe(true);
  await expect.poll(lit).toEqual(["sent"]);
  expect(await cursorDrawn()).toBe(false);
  await userEvent.keyboard("{Escape}");
  await expect.poll(inNoteBox).toBe(false);

  const referred = await words("failed", frame);
  await referred.page.showReferences(referred.range);
  await expect.poll(inNoteBox).toBe(true);
  await expect.poll(lit).toEqual(["failed"]);
  await userEvent.keyboard("{Escape}");
  await expect.poll(inNoteBox).toBe(false);

  // Reference with nothing to pick does not press Point at off when it is already on.
  command(bridge, "cards.point-at");
  await expect.poll(() => useShellStore.getState().pointAtCard).not.toBeNull();
  const pointed = useShellStore.getState().pointAtCard;
  const empty = await words("plain", frame);
  await empty.page.showReferences(new Range(empty.line, empty.from, empty.line, empty.from));
  expect(useShellStore.getState().pointAtCard).toBe(pointed);
});
