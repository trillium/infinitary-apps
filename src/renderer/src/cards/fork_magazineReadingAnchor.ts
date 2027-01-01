import { placeWritten } from "../app/stage/fork_readingRoom";
import { keepHeldPoint } from "./fork_heldPoint";
import { scrollLead } from "./fork_scrollLead";

/**
 * The reading place across a change between one column and two
 * (docs/renderer.md, "Two columns on maximized cards"). `holdReadingAnchor`
 * keeps a fraction of the scroller's height, which is no place once balanced
 * columns and screen-high cuts have moved the text, so while the body flows in
 * two columns, or has just left them, the frame's bridge keeps the place: it
 * remembers the part at the top edge and the next part in view, keeps whichever
 * comes first after the layout, and reports where that part now starts
 * (`magazine-place`), or 0 for the card's first words, and `keepMagazinePlace`
 * scrolls the card's body to it, unless a program sent the card to a point
 * (./fork_heldPoint).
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
 * frame in the body (More room for cards), so the body stays at its top instead of scrolling them away.
 */
const TOP_OF_PAGE_PX = 48;

/** Scrolls the card body holding `frame` so the part at `top` in the frame's page is in view. */
export function keepMagazinePlace(frame: HTMLIFrameElement | null, top: number): void {
  const scroller = frame?.closest<HTMLElement>("[data-card-body]");
  // A point a program sent the card to wins over the part read before it.
  if (!frame || !scroller || keepHeldPoint(scroller)) return;
  if (top <= TOP_OF_PAGE_PX && scroller.scrollTop <= scrollLead(scroller)) {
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
