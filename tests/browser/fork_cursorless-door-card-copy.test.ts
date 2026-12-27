import { afterEach, expect, test, vi } from "vitest";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { windowIde } from "../../src/renderer/src/hats/hatAllocator";
import type { HatLine } from "../../src/renderer/src/hats/hatTargets";
import {
  command,
  copyAndFlash,
  drawHats,
  hatOn,
  installDoorPage,
  mount,
  noCommands,
  type takeHatTarget,
  withCardLines,
} from "./cursorlessDoorKit";

/**
 * Intent (FORK-1411, filed from the review of FORK-1409): a range or a pair
 * over several lines of a card's page, or of a block of code that names no
 * language, reads, copies and flashes only that page's or that block's own
 * lines, never the window's words drawn beside them.
 */

installDoorPage();

afterEach(() => {
  vi.restoreAllMocks();
});

type Target = ReturnType<typeof takeHatTarget>;
const CURLY = { type: "surroundingPair", delimiter: "curlyBrackets" };
const curlyAround = (target: Target) => ({
  ...target,
  modifiers: [{ type: "containingScope", scopeType: CURLY }],
});
const past = (anchor: Target, active: Target) => ({
  type: "range",
  anchor,
  active,
  excludeAnchor: false,
  excludeActive: false,
});

const overlaps = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const rectOf = (element: Element | null) => (element as Element).getBoundingClientRect();

/** Three lines of a card's page with two of the window's own rows drawn at heights between them, as a thread beside a card draws them. */
const BESIDE_PROSE = (own: HatLine[], card: (text: string) => HatLine): HatLine[] => [
  card("Berry opens the first line"),
  own[0] as HatLine,
  card("Cherry fills the second line"),
  own[1] as HatLine,
  card("Damson closes the third line"),
];
/** Lines of a card's code that names no language, with the window's two rows drawn between them. */
const BESIDE_CODE = (own: HatLine[], card: (text: string) => HatLine): HatLine[] => [
  card("function add(first) {"),
  own[0] as HatLine,
  card("return first;"),
  own[1] as HatLine,
  card("}"),
];
const ROWS = `<p data-row>Thread row one</p><p data-row>Thread row two</p>`;
const windowRows = () => [...document.querySelectorAll("[data-row]")].map(rectOf);

test("copy air past bat over three lines of a card's page copies and flashes the card's lines alone", async () => {
  await withCardLines(ROWS, BESIDE_PROSE, async (hat, _asked, frame) => {
    const { copied, flashed } = await copyAndFlash(past(hat("Berry"), hat("Damson")));
    expect(copied).toEqual(["Berry opens the first line\nCherry fills the second line\nDamson"]);
    // The stand-in page draws one box on each of its three lines, and the window's rows between them draw none.
    expect(flashed).toHaveLength(3);
    for (const box of flashed) expect(overlaps(box, rectOf(frame))).toBe(true);
    for (const row of windowRows())
      for (const box of flashed) expect(overlaps(box, row)).toBe(false);
  });
});

test("copy curly over several lines of a card's code that names no language copies the code alone", async () => {
  await withCardLines(ROWS, BESIDE_CODE, async (hat) => {
    const { copied, flashed } = await copyAndFlash(curlyAround(hat("return")));
    expect(copied).toEqual(["{\nreturn first;\n}"]);
    expect(flashed.length).toBeGreaterThan(0);
    for (const row of windowRows())
      for (const box of flashed) expect(overlaps(box, row)).toBe(false);
  });
});

// Another block drawn beside it puts its own braces at the heights between the block's lines, where a search of one
// text over both would pair the second block's "{" with the first block's "}".
test("copy curly in the window's block of code that names no language reads, copies and flashes the block alone, not the block beside it", async () => {
  mount(
    `<div style="display: flex; line-height: 20px"><pre style="width: 300px; margin: 0">function add(first) {\n  return first;\n}</pre><pre data-row style="margin: 0">if (ready) {\n  start();\n}</pre></div>`,
  );
  const { copied, flashed } = await copyAndFlash(curlyAround(hatOn("return")));
  expect(copied).toEqual(["{\n  return first;\n}"]);
  const block = rectOf(document.querySelector("pre"));
  expect(flashed.length).toBeGreaterThan(0);
  for (const box of flashed) expect(overlaps(box, block)).toBe(true);
  for (const row of windowRows()) for (const box of flashed) expect(overlaps(box, row)).toBe(false);
});

/** Intent (FORK-1411): a range cannot hold the window's words and a card's at once, so it is refused in words, never copied with the words between them. */
test("copy from the window's words past a card's words is refused and copies nothing", async () => {
  await withCardLines(ROWS, BESIDE_PROSE, async (hat) => {
    const written = vi.spyOn(windowIde.clipboard, "writeText").mockResolvedValue(undefined);
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [command({ name: "copyToClipboard", target: past(hat("one"), hat("Damson")) })],
      noCommands,
    );
    expect(answer).toEqual({
      ran: false,
      message: "Cannot form range between targets in different editors",
    });
    expect(written).not.toHaveBeenCalled();
  });
});

/** Intent (FORK-1411): a block of code is an editor of its own, so "this" must still name the words a person selected in the prose beside the block nearest the cursor. */
test.each([
  ["names no language", "<pre>"],
  ["names its language", '<pre class="language-ts">'],
])("copy this copies the prose a person selected when the nearest block %s", async (_, open) => {
  const root = mount(`${open}const first = 1;\nconst second = 2;</pre><p>Pick the plum today.</p>`);
  drawHats();
  const words = (root.querySelector("p") as HTMLElement).firstChild as Text;
  const selection = window.getSelection();
  selection?.removeAllRanges();
  const range = document.createRange();
  range.setStart(words, "Pick the ".length);
  range.setEnd(words, "Pick the plum".length);
  selection?.addRange(range);
  const { copied } = await copyAndFlash({ type: "primitive", mark: { type: "cursor" } });
  expect(copied).toEqual(["plum"]);
});
