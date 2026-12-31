import { DEFAULT_HATS } from "@shared/hats";
import { afterEach, expect, test } from "vitest";
import { forgetHats, type PlacedHat, placeAllHats } from "../../src/renderer/src/hats/hatAllocator";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { openSize } from "./window";

/**
 * Intent: the hats journey's step "a word keeps its hat when the message
 * scrolls by a line" failed because a word in the message box being typed in
 * lost its hat when the Cursorless panel's words joined the window a moment
 * later: the box's words ranked behind the window's other text. Cursorless
 * ranks from the editor that holds focus. The layout puts a button's corner
 * nearer the box's middle than the box's own lines, as the card's Approve
 * button sat over the tall message box in the journey's window. Hats rank
 * from the focused box's caret (FORK-909), so the caret sits where typing
 * leaves it, at the end of the box's text.
 *
 * Every word is "ab", so each choice is forced by Cursorless's documented
 * rules (cursorless.org, "Hat assignment"): the nearest word picks first, a
 * gray dot before a colored one, the second letter before the first. Twelve
 * hats fit over a and b with the default five colors.
 */

const mounted: HTMLElement[] = [];

function mount(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.append(root);
  mounted.push(root);
  return root;
}

afterEach(() => {
  for (const root of mounted.splice(0)) root.remove();
  forgetHats();
});

/** Where the overlay ranks from: the middle of the focused control (`HatsOverlay.tsx`). */
function placeFromFocus(): PlacedHat[] {
  const focused = document.activeElement?.getBoundingClientRect();
  if (!focused) throw new Error("nothing holds focus");
  const scan = scanHatLines();
  try {
    return placeAllHats(scan.lines, DEFAULT_HATS, {
      x: focused.left + focused.width / 2,
      y: focused.top + focused.height / 2,
    }).placed;
  } finally {
    scan.release();
  }
}

/** Each of the box's lines with its hat, by the line's place in the box's text ("ab\n" is three characters). */
function boxHats(placed: PlacedHat[], box: HTMLTextAreaElement): Record<number, string> {
  return Object.fromEntries(
    placed
      .filter((hat) => hat.line.field === box)
      .map((hat) => [hat.start / 3, `${hat.style} ${hat.grapheme}`]),
  );
}

test("the box that holds focus ranks first, so its words keep their hats when more words join the window", async () => {
  await openSize();
  forgetHats();
  const root = mount(`
    <button id="approve" style="position:fixed;left:600px;top:380px;font:16px monospace">ab</button>
    <textarea id="box" style="position:fixed;left:373px;top:490px;width:496px;height:198px;margin:0;padding:0;border:0;font:16px/20px monospace;resize:none">ab\nab\nab</textarea>`);
  const box = root.querySelector<HTMLTextAreaElement>("#box") as HTMLTextAreaElement;
  const button = root.querySelector<HTMLButtonElement>("#approve") as HTMLButtonElement;
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);

  const first = placeFromFocus();
  // The caret's line, the box's last, picks first, then the lines above it; the button picks after all three.
  expect(boxHats(first, box)).toEqual({ 0: "blue b", 1: "default a", 2: "default b" });
  const onButton = first.find((hat) => hat.line.segments[0]?.element === button);
  expect(onButton && `${onButton.style} ${onButton.grapheme}`).toBe("green b");

  // Ten more words, as a panel's lines answer after the window's own: eight hats are left for them.
  mount(
    `<div style="position:fixed;left:940px;top:60px;font:16px monospace">${'<p style="margin:0">ab</p>'.repeat(10)}</div>`,
  );
  expect(boxHats(placeFromFocus(), box)).toEqual({ 0: "blue b", 1: "default a", 2: "default b" });
});

test("an empty box that holds focus does not outrank a draft nearer the cursor", async () => {
  await openSize();
  forgetHats();
  const root = mount(`
    <textarea id="empty" placeholder="ab" style="position:fixed;left:100px;top:100px;width:200px;height:20px;margin:0;padding:0;border:0;font:16px/20px monospace;resize:none"></textarea>
    <textarea id="draft" style="position:fixed;left:100px;top:124px;width:200px;height:60px;margin:0;padding:0;border:0;font:16px/20px monospace;resize:none">ab\nab\nab</textarea>`);
  const empty = root.querySelector<HTMLTextAreaElement>("#empty") as HTMLTextAreaElement;
  const draft = root.querySelector<HTMLTextAreaElement>("#draft") as HTMLTextAreaElement;
  empty.focus();
  const placed = placeFromFocus();
  // The draft's top line is nearest the cursor, so the draft picks before the empty box's hint.
  expect(boxHats(placed, draft)).toEqual({ 0: "default b", 1: "default a", 2: "blue b" });
  const hint = placed.find((hat) => hat.line.field === empty);
  expect(hint && `${hint.style} ${hint.grapheme}`).toBe("green b");
});

/**
 * Intent (the approved plan's words, "The box's hat works like any hat"; FORK-928 review, finding
 * f-window-hint-ranks-last): an unfocused empty box in the window ranks by its distance down the page like a word,
 * so a crowded window, whose words use up every hat over a and b, still gives a box next to the cursor its hat.
 */
test("an empty window box beside the cursor wears a hat among more words than hats", async () => {
  await openSize();
  forgetHats();
  const words = Array.from(
    { length: 14 },
    (_, at) =>
      `<p style="position:fixed;left:40px;top:${100 + at * 24}px;margin:0;font:16px/20px monospace">ab</p>`,
  ).join("");
  const root = mount(
    `${words}<input id="hint" placeholder="ab" style="position:fixed;left:200px;top:${100 + 7 * 24}px;width:120px;margin:0;font:16px/20px monospace">`,
  );
  const box = root.querySelector<HTMLInputElement>("#hint") as HTMLInputElement;
  const rect = box.getBoundingClientRect();
  const scan = scanHatLines();
  try {
    const { placed } = placeAllHats(scan.lines, DEFAULT_HATS, {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
    expect(placed.some((hat) => hat.line.field === box)).toBe(true);
  } finally {
    scan.release();
  }
});
