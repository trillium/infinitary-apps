import { placeWritten } from "../app/stage/fork_readingRoom";
import { leadHeight } from "../design/cards/cardLead";

/**
 * The reading place across a change between one column and two
 * (docs/renderer.md, "Two columns on maximized cards"). `holdReadingAnchor`
 * keeps a fraction of the scroller's height, which is no place once balanced
 * columns and screen-high cuts have moved the text, so while the body flows in
 * two columns, or has just left them, the frame's bridge keeps the place: it
 * remembers the part at the top edge and the next part in view, keeps whichever
 * comes first after the layout, and reports where that part now starts
 * (`magazine-place`), or 0 for the card's first words, and `keepMagazinePlace`
 * scrolls the card's body to it.
 */

/** Marks the card body's wrapper while its frame is told to draw two columns (`PrototypeBody.tsx`). */
export const COLUMNS_MARK = "data-magazine-columns";

/** How many columns the card body in `scroller` is told to draw. */
export const columnsIn = (scroller: HTMLElement): 1 | 2 =>
  scroller.querySelector(`[${COLUMNS_MARK}]`) ? 2 : 1;

/** How far below the top edge of the body the part being read is put, in CSS pixels. */
const PART_MARGIN_PX = 8;

/**
 * A part this near the top of the frame's page is the card's top: the title and the lines under it stand above the
 * frame in the body, so the body stays at its top instead of scrolling them away.
 */
const TOP_OF_PAGE_PX = 48;

/**
 * Scrolls the card body holding `frame` so the part at `top` in the frame's page is in view. `columns` is whether the
 * page was in two columns as it read that place: a page that has its new size but not yet word of the change still
 * names the part it kept at the change before, which the reader may have left, so that place moves nothing. The page
 * names another once it has turned.
 */
export function keepMagazinePlace(
  frame: HTMLIFrameElement | null,
  top: number,
  columns: boolean,
): void {
  const scroller = frame?.closest<HTMLElement>("[data-card-body]");
  if (!frame || !scroller || columns !== (columnsIn(scroller) === 2)) return;
  if (top <= TOP_OF_PAGE_PX && scroller.scrollTop <= leadHeight(scroller)) {
    scroller.scrollTop = 0;
  } else {
    const shift =
      frame.getBoundingClientRect().top +
      top -
      scroller.getBoundingClientRect().top -
      PART_MARGIN_PX;
    scroller.scrollTop += shift;
  }
  placeWritten(scroller);
}
