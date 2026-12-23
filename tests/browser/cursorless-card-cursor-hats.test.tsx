import { expect, test } from "vitest";
import { Selection } from "../../src/renderer/src/cursorless/lib-common/index";
import { allocateOver } from "../../src/renderer/src/hats/hatAllocator";
import { readFrameLines } from "../../src/renderer/src/hats/hatFrames";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { DEFAULT_HATS } from "../../src/shared/hats";
import { ANNOTATION_TITLE } from "../fixtures/cardAnnotations";
import { cursorChar, placeWords, vimWindow } from "./cardVisual";
import { inCardBody } from "./stack";

/**
 * Intent (FORK-909, the captain: "we will need to recalculate hats based on
 * cursor position ... I like greedy hat reallocation in cursorless"): once a
 * Cursorless pre or post puts the card's cursor on a word of its body, hats
 * rank from that word, though focus stays on the card and no selection marks
 * the cursor. Under greedy stability, Settings' default, the words nearest the
 * cursor take the gray dots, which cost least. The real window shows the
 * annotation example in its real body and bridge, with a row of five "queue"s
 * put first so it is in view: its letters q, u and e make three gray dots, so
 * the three "queue"s nearest the cursor wear them. Each pre or post is played
 * as the door plays it: the window's editors over the page's real read, then
 * SetSelection's call.
 */

const ROW = "queue queue queue queue queue";
const HIGHLIGHT = { focusEditor: true, highlightWord: true } as const;

test("hats rank from the card's cursor after pre or post puts it on a word", async () => {
  const { frame } = await vimWindow();
  await inCardBody(
    ANNOTATION_TITLE,
    (text) => {
      const row = document.createElement("p");
      row.textContent = text;
      document.body.prepend(row);
    },
    ROW,
  );
  // Where each "queue" of the row that wears a gray hat starts, from a new allocation over the page's next read.
  const grayInRow = async () => {
    const read = await readFrameLines(null);
    const scan = scanHatLines();
    try {
      return allocateOver([...scan.lines, ...read], DEFAULT_HATS, { x: 0, y: 0 })
        .filter(
          (hat) =>
            hat.hatStyle === "default" &&
            hat.token.editor.document.lineAt(hat.token.range.start.line).text === ROW,
        )
        .map((hat) => hat.token.range.start.character)
        .sort((a, b) => a - b);
    } finally {
      scan.release();
    }
  };
  const putCursor = async (at: number, char: string) => {
    const { page, line } = await placeWords(ROW, frame);
    await page.setSelections([new Selection(line, at, line, at)], HIGHLIGHT);
    await expect.poll(() => cursorChar()).toBe(char);
  };

  // Pre on the fourth "queue", then on the first, then post on the last, which ends its paragraph and so puts the cursor on its last letter.
  await putCursor(18, "q");
  expect(await grayInRow()).toEqual([12, 18, 24]);
  await putCursor(0, "q");
  expect(await grayInRow()).toEqual([0, 6, 12]);
  await putCursor(ROW.length, "e");
  expect(await grayInRow()).toEqual([12, 18, 24]);
});
