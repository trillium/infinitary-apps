import { expect, test } from "vitest";
import { latestPlacement, windowIde } from "../../src/renderer/src/hats/hatAllocator";
import { drawHats, installDoorPage, mount } from "./cursorlessDoorKit";

/**
 * Intent (FORK-1423): in a one-line text box of the window scrolled sideways,
 * each hat sits over the word it names, and flash and highlight follow. A
 * person names the word they see under a hat, so a hat that names a word out
 * of sight edits text nobody was looking at. Where a word really is comes from
 * Chromium's own caret lookup, never from the copy the hats are measured in.
 */

installDoorPage();

const WORDS =
  "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa";

/** A box that shows about sixteen of the characters, with a padding wide enough to hide three more on each side. */
function sidewaysBox(dir: "ltr" | "rtl" = "ltr"): HTMLInputElement {
  const root = mount(
    `<input type="text" dir="${dir}" style="font:16px monospace;width:224px;box-sizing:border-box;border:1px solid;padding:4px 32px" value="${WORDS}">`,
  );
  return root.querySelector("input") as HTMLInputElement;
}

/** The place in the box's text that Chromium puts a caret for a click at `x`. */
function caretAt(box: HTMLInputElement, x: number): number {
  const edge = box.getBoundingClientRect();
  const found = document.caretPositionFromPoint(x, edge.top + edge.height / 2);
  expect(found?.offsetNode).toBe(box);
  return found?.offset ?? Number.NaN;
}

/** The part of the box its words show in: Chromium cuts them off at the padding. */
function sight(box: HTMLInputElement): { left: number; right: number } {
  const edge = box.getBoundingClientRect();
  return { left: edge.left + 33, right: edge.right - 33 };
}

function hatsOver(box: HTMLInputElement) {
  const hats = drawHats().filter((hat) => hat.line.field === box);
  expect(hats.length).toBeGreaterThan(1);
  return hats;
}

/** The characters `from` to `to` of the box's one line, as the engine names a range of them. */
const characters = (from: number, to: number) =>
  ({
    type: "character",
    start: { line: 0, character: from },
    end: { line: 0, character: to },
  }) as never;

const drawn = () =>
  [...document.querySelectorAll("[data-cursorless-range]")].map((range) =>
    range.getBoundingClientRect(),
  );

for (const [name, dir, scrolled] of [
  ["part way", "ltr", 200],
  ["to its end", "ltr", 10_000],
  ["part way, in a box written from right to left", "rtl", -200],
] as const)
  test(`each hat over a one-line box scrolled ${name} sits over the character it names`, () => {
    const box = sidewaysBox(dir);
    box.scrollLeft = scrolled;
    expect(Math.abs(box.scrollLeft)).toBeGreaterThan(100);
    const { left, right } = sight(box);
    const seen = [caretAt(box, left + 1), caretAt(box, right - 1)].sort((a, b) => a - b);
    for (const hat of hatsOver(box)) {
      expect(hat.x, hat.word).toBeGreaterThan(left);
      expect(hat.x, hat.word).toBeLessThan(right);
      // A little before a character's middle, a caret goes before that character.
      expect(WORDS.charAt(caretAt(box, hat.x - 2)), hat.word).toBe(hat.grapheme);
      expect(hat.start, hat.word).toBeGreaterThanOrEqual((seen[0] ?? Number.NaN) - 1);
      expect(hat.end, hat.word).toBeLessThanOrEqual((seen[1] ?? Number.NaN) + 1);
    }
  });

test("a flash over a word of a one-line box scrolled sideways covers that word, and one over the whole line stays in the box", async () => {
  const box = sidewaysBox();
  box.scrollLeft = 200;
  const word = hatsOver(box).find((hat) => WORDS.split(" ").includes(hat.word));
  if (!word) throw new Error("no whole word shows in the box");
  const editor = latestPlacement()?.editors.boxes[0] as never;
  await windowIde.flashRanges([
    { style: "referenced" as never, editor, range: characters(word.start, word.end) },
  ]);
  const [flash, ...more] = drawn();
  if (!flash) throw new Error("no flash was drawn");
  expect(more).toEqual([]);
  expect(WORDS.slice(caretAt(box, flash.left + 2), caretAt(box, flash.right - 2))).toBe(word.word);

  document.querySelector("[data-cursorless-ranges]")?.remove();
  await windowIde.flashRanges([
    { style: "referenced" as never, editor, range: characters(0, WORDS.length) },
  ]);
  const { left, right } = sight(box);
  expect(drawn().map((rect) => [Math.round(rect.left), Math.round(rect.right)])).toEqual([
    [Math.round(left), Math.round(right)],
  ]);
});

test("a highlight over a word of a one-line box follows it as the box scrolls sideways, and goes with it out of sight", async () => {
  const box = sidewaysBox();
  box.scrollLeft = 200;
  const word = hatsOver(box).find((hat) => WORDS.split(" ").includes(hat.word));
  if (!word) throw new Error("no whole word shows in the box");
  await windowIde.setHighlightRanges(
    "find",
    latestPlacement()?.editors.boxes[0] as never,
    [characters(word.start, word.end)] as never,
  );
  const lit = () =>
    drawn().map((rect) => WORDS.slice(caretAt(box, rect.left + 2), caretAt(box, rect.right - 2)));
  expect(lit()).toEqual([word.word]);
  const before = drawn()[0]?.left ?? Number.NaN;
  box.scrollLeft = 190;
  await expect.poll(() => Math.round((drawn()[0]?.left ?? Number.NaN) - before)).toBe(10);
  expect(lit()).toEqual([word.word]);
  box.scrollLeft = 0;
  await expect.poll(drawn).toEqual([]);
});
