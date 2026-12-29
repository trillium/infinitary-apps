/**
 * A draft in a text box that sizes itself to its draft in pixels
 * (ComposerField), as the tests of Line height for hats read its hats
 * (docs/hats.md, "Line height for hats").
 */

/** Four lines, under the message box's cap, so the box grows to hold each of them. */
export const DRAFT = [
  "Please gather the quarterly figures,",
  "then bring the glossary up to date,",
  "keep the jumpy paragraphs apart,",
  "and copy every heading into the index.",
].join("\n");

export const DRAFT_LINES = DRAFT.split("\n").length;

/**
 * How many of `DRAFT`'s lines in `box` wear a hat: a hat over a word of a
 * line names that word, lies across the box, and sits in the top of that
 * line's box, above its letters, so its bottom is within half a line of the
 * line box's top.
 */
export function draftLinesWithHats(box: HTMLTextAreaElement): number {
  const edges = box.getBoundingClientRect();
  const style = getComputedStyle(box);
  const line = Number.parseFloat(style.lineHeight);
  const first = edges.top + Number.parseFloat(style.paddingTop) - box.scrollTop;
  const hats = [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")]
    .map((hat) => ({ word: hat.dataset.hatWord ?? "", at: hat.getBoundingClientRect() }))
    .filter(({ at }) => {
      const middle = at.left + at.width / 2;
      return edges.left <= middle && middle <= edges.right;
    });
  return DRAFT.split("\n").filter((text, index) => {
    const top = first + index * line;
    const words = new Set(text.match(/[\p{L}\p{N}]+/gu));
    return hats.some(({ word, at }) => words.has(word) && Math.abs(at.bottom - top) < line / 2);
  }).length;
}
