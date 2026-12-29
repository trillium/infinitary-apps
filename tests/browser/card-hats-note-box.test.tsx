import { DEFAULT_HATS } from "@shared/hats";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { runHatAction } from "../../src/renderer/src/hats/hatActions";
import { placeAllHats } from "../../src/renderer/src/hats/hatAllocator";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { NOTE_COMMENT_LABEL } from "../../src/shared/cardNotes";
import { ANNOTATION_RANGE, ANNOTATION_TITLE } from "../fixtures/cardAnnotations";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { bodyDrawn, inCardBody, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Intent: the captain's Dec 17 answer (b): hat edits work in the Annotate
 * note box. The box is drawn by the window, and chuck and change write only
 * in a field marked `data-composer-field`, which this box lacked; the edit
 * must reach the note's draft, not only the field's text.
 */
test("a word typed in Annotate's note box is chucked by its hat, and the note's draft follows", async () => {
  await openSize();
  await openWindow(fakeBridge(await seededHome()));
  const frame = await bodyDrawn(ANNOTATION_TITLE);
  await stageAtRest();
  await userEvent.click(page.getByRole("button", { name: "Point at", exact: true }));
  frame.focus();
  await inCardBody(
    ANNOTATION_TITLE,
    (words) => {
      const paragraph = document.querySelector("p");
      const node = paragraph?.firstChild;
      if (!paragraph || !node) throw new Error("missing annotation example paragraph");
      const start = (node.textContent ?? "").indexOf(words);
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + words.length);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      paragraph.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    },
    ANNOTATION_RANGE,
  );
  const note = page.getByRole("textbox", { name: NOTE_COMMENT_LABEL });
  await expect.element(note).toBeVisible();
  await userEvent.click(note);
  await userEvent.keyboard("explore the upstream lift");
  await expect.element(note).toHaveValue("explore the upstream lift");

  const scan = scanHatLines();
  const { placed } = placeAllHats(scan.lines, DEFAULT_HATS, { x: 0, y: 0 });
  scan.release();
  const hat = placed.find((one) => one.word === "upstream" && one.line.field === note.element());
  if (!hat) throw new Error("no hat over upstream in the note box");
  expect(runHatAction("chuck", hat, null)).toEqual({ done: true });
  await expect.element(note).toHaveValue("explore the lift");
  // The draft is what Send reads: typing at the caret the chuck left must not bring the word back.
  await userEvent.keyboard("!");
  await expect.element(note).toHaveValue("explore the !lift");
});
