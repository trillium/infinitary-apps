import { CHANGE_GUTTER_PX } from "./prototypeSrcdoc";

/**
 * Two columns on a maximized card whose body reads as prose (docs/renderer.md,
 * "Two columns on maximized cards"). The bridge marks the document
 * `data-inf-columns` while Settings → Appearance → Two columns on wide cards is
 * on and the card is maximized, and `data-inf-maximized="reading"` for a body
 * that is not a preview, so a preview, a card on the stage and the switch off
 * all keep `CARD_MAXIMIZED_STYLE`'s one centered column.
 *
 * The columns are balanced (`columns`), never `column-wrap` rows: wrap rows
 * stretch every row to the screen's height. Words, lists and headings flow; a
 * box, a figure, a question, a list item and a part with a change bar stay
 * whole. A table, code, a picture group, a lone picture or a figure in the
 * reading flow spans both columns, and keeps `CARD_MAXIMIZED_STYLE`'s breakout
 * width, which reads the body's width the columns also keep; inside a box it
 * keeps to the box. `[data-inf-band-break]` is the empty marker the bridge puts
 * between two screens of a band (`FRAME_MAGAZINE_SCRIPT`).
 */
const ON = 'html[data-inf-columns][data-inf-maximized="reading"]';
const FLOW = `${ON} :is(body, body > :is(section, article):not([class], [style]))`;
const MEASURE = "2 * 66ch + 48px + 2 * var(--space-1)";
/** The 66-character measure's own width, for how far the risk chart reaches into the body. */
const BODY_WIDTH = `min(100vw, ${MEASURE})`;
/** How far the card chrome's box reaches left of the body's right edge. */
const REACH = `(var(--inf-inset-width, 0px) - var(--space-1) - (100vw - ${BODY_WIDTH}) / 2)`;

export const MAGAZINE_COLUMNS_STYLE = `
  ${ON} body {
    max-width: calc(${MEASURE});
    columns: 40ch 2; column-gap: 48px; column-rule: 1px solid var(--line-1);
  }
  ${ON} body:has([data-inf-bars]) { max-width: calc(${MEASURE} + ${CHANGE_GUTTER_PX}px); }
  ${ON} body :where(.inf-panel, [class]:not(.inf-muted, .inf-mono), [style], figure, table, pre, fieldset, details, blockquote, li, img, svg, tr, [data-inf-changed]) {
    break-inside: avoid;
  }
  ${ON} body details[open] { break-inside: auto; }
  ${ON} body :is(h1, h2, h3, h4, h5, h6, summary, legend) { break-after: avoid; }
  ${FLOW} > :is(table, pre, .inf-pictures, figure, img, svg, [data-inf-band-break]) { column-span: all; }
  ${FLOW} > :is(table, pre, .inf-pictures, figure, img, svg) { margin-block: var(--space-4); }
  ${ON} [data-inf-band-break] {
    height: 0; margin: var(--space-5) 0; border-top: 1px solid var(--line-1);
  }
  ${ON} [data-inf-bar] { inset-inline-start: calc(anchor(start) - ${CHANGE_GUTTER_PX + 2}px); }
  /* The chrome's box floats over the first lines on one column; across two it is a band, only where it reaches the body. */
  ${ON} body > [data-inf-inset] {
    float: none; column-span: all; width: auto; margin: 0;
    height: min(var(--inf-inset-height, 0px), 1000 * max(0px, ${REACH}));
  }
`;
