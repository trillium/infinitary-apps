// Budgeting text in a monospace face. The app draws diagram text in a mono face,
// where a character is 0.6 em wide, and an East Asian wide character takes two
// of those cells. A box title is drawn at 14px and a body line or a wire label
// at 12.5px, so a title cell is 8.4px and a line cell is 7.5px.

const MONO_CELL_EM = 0.6;
const TITLE_FONT_PX = 14;
const LINE_FONT_PX = 12.5;

const TITLE_CELL_PX = TITLE_FONT_PX * MONO_CELL_EM;
const LINE_CELL_PX = LINE_FONT_PX * MONO_CELL_EM;

// Ranges a terminal-style width table counts as two cells: Hangul Jamo, CJK
// symbols through Yi, Hangul syllables, compatibility ideographs, vertical and
// small forms, fullwidth forms, emoji and the CJK extension planes.
const WIDE_RANGES: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
  [0x2e80, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  // The gap between two facts (../factGap.ts), an em wide where a cell is 0.6 em.
  [0x2003, 0x2003],
  [0x1f300, 0x1f64f],
  [0x1f900, 0x1f9ff],
  [0x20000, 0x3fffd],
];

function cellsOfCodePoint(codePoint: number): number {
  return WIDE_RANGES.some(([low, high]) => codePoint >= low && codePoint <= high) ? 2 : 1;
}

function cellsOfText(text: string): number {
  let cells = 0;
  for (const character of text) cells += cellsOfCodePoint(character.codePointAt(0) ?? 0);
  return cells;
}

function titleWidthOf(text: string): number {
  return cellsOfText(text) * TITLE_CELL_PX;
}

function lineWidthOf(text: string): number {
  return cellsOfText(text) * LINE_CELL_PX;
}

// A tiny epsilon keeps a width that holds a whole number of cells from losing one to
// binary rounding: 512.4 / 8.4 is 60.99999999999999, which floors to 60 cells, not 61.
function cellsThatFit(widthPx: number, cellPx: number): number {
  return Math.max(1, Math.floor(widthPx / cellPx + 1e-9));
}

export {
  cellsOfText,
  cellsThatFit,
  LINE_CELL_PX,
  LINE_FONT_PX,
  lineWidthOf,
  TITLE_CELL_PX,
  TITLE_FONT_PX,
  titleWidthOf,
};
