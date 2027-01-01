import { afterEach, expect, test, vi } from "vitest";
import { type HatLine, scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { installDoorPage, mount } from "./cursorlessDoorKit";

/**
 * Intent: pasting an address thousands of characters long into a text box held
 * the window still for seconds, since the hats measured the word a character at
 * a time to find the part that shows. A word is measured a few times however
 * long it is, and the part found is the one a reading of every character finds.
 */

installDoorPage();

afterEach(() => vi.restoreAllMocks());

const ADDRESS = `http://127.0.0.1:53817/callback?code=${"c".repeat(17_000)}`;

/** The characters of a line's one piece that show, each measured by itself against what clips them. */
function readEach(line: HatLine): { from: number; to: number } | null {
  const [piece, ...more] = line.segments;
  if (!piece || more.length > 0) throw new Error("the line is not one piece");
  const sight = piece.clip ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  const range = document.createRange();
  const shown: number[] = [];
  for (let at = piece.from; at < piece.to; at += 1) {
    range.setStart(piece.node, at);
    range.setEnd(piece.node, at + 1);
    const { left, top, width, height } = range.getBoundingClientRect();
    if (width === 0 && height === 0) continue;
    const [x, y] = [left + width / 2, top + height / 2];
    if (x < Math.max(0, sight.left) || x > Math.min(window.innerWidth, sight.right)) continue;
    if (y < Math.max(0, sight.top) || y > Math.min(window.innerHeight, sight.bottom)) continue;
    shown.push(at - piece.from);
  }
  const [first] = shown;
  return first === undefined ? null : { from: first, to: (shown.at(-1) ?? first) + 1 };
}

test("the part of a pasted address that shows is found with few measures", () => {
  const root = mount(`<input type="text" style="font:16px monospace;width:224px">`);
  const box = root.querySelector("input") as HTMLInputElement;
  box.value = ADDRESS;
  box.scrollLeft = box.scrollWidth;
  const measured = vi.spyOn(Range.prototype, "getBoundingClientRect");
  const scan = scanHatLines();
  const line = scan.lines.find((each) => each.field === box);
  scan.release();
  expect(measured.mock.calls.length).toBeLessThan(200);
  expect(line?.shown?.to).toBe(ADDRESS.length);
  expect(line?.shown?.from).toBeGreaterThan(ADDRESS.length - 40);
});

const LATIN =
  "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike ".repeat(3);
const MIXED = "ab שלום cd مرحبا ef 12 שלום עולם gh e\u0301e\u0301 👩‍💻👩‍💻 ij ".repeat(5);

for (const [name, html, scrolled] of [
  ["a box scrolled part way", `<input type="text" style="width:224px">`, 700],
  ["a box written from right to left", `<input type="text" dir="rtl" style="width:224px">`, -700],
  ["a box of many lines", `<textarea style="width:224px;height:40px"></textarea>`, 0],
] as const)
  for (const words of [LATIN, MIXED])
    test(`${name} shows the same part of ${words === LATIN ? "one script" : "two scripts"} as a reading of each character`, () => {
      const box = mount(html).querySelector("input, textarea") as HTMLInputElement;
      box.value = words;
      box.scrollLeft = scrolled;
      if (box instanceof HTMLTextAreaElement) box.scrollTop = 50;
      const scan = scanHatLines();
      const line = scan.lines.find((each) => each.field === box);
      if (!line?.shown) throw new Error("the box has no line that shows");
      expect(line.shown).toEqual(readEach(line));
      expect(line.shown.to - line.shown.from).toBeLessThan(words.length);
      scan.release();
    });

test("words an ellipsis cuts show the same part as a reading of each character", () => {
  const root = mount(
    `<div style="width:224px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${LATIN}</div>`,
  );
  const scan = scanHatLines();
  const line = scan.lines.find((each) => root.contains(each.segments[0]?.element ?? null));
  if (!line?.shown) throw new Error("the row has no line that shows");
  expect(line.shown).toEqual(readEach(line));
  expect(line.shown.to).toBeLessThan(LATIN.length);
  scan.release();
});
