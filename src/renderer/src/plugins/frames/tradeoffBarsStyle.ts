/**
 * The tradeoff chart drawn as bars (`src/shared/tradeoffBars.ts`): each
 * option a row with its words, then one bar per heading. One grid holds
 * every option, and each option and its bars take its columns as a subgrid,
 * so the headings' names share one column and every bar starts at one edge,
 * whatever each name's length. A bar is three steps filled up to the
 * option's level, the recommended option's in the accent. A chart narrower
 * than words and bars side by side need, as on a phone or in a regular
 * card, puts each option's bars under its words. The 560 px edge stands
 * between a regular card's chart (at most 486 px) and a wide card's beside
 * its mini-map and a scrollbar that takes room (about 587 px), so a wide
 * card keeps its bars beside the words. The option's picked,
 * focused and pill marks are the chart's shared rules (frameStylesheet.ts).
 */
export const TRADEOFF_BARS_STYLE = `
  [data-inf-tradeoff-chart="bars"] { container-type: inline-size; }
  [data-inf-tradeoff-rows] {
    display: grid; row-gap: var(--space-2);
    grid-template-columns: minmax(0, 5fr) max-content minmax(0, 4fr);
  }
  [data-inf-tradeoff-rows] > [data-inf-tradeoff-pick] {
    grid-column: 1 / -1; display: grid; grid-template-columns: subgrid;
    column-gap: var(--space-3); row-gap: var(--space-1); align-items: center;
    padding: var(--space-2) var(--space-3);
  }
  [data-inf-tradeoff-rows] p { grid-column: 1; margin: 0; }
  [data-inf-tradeoff-bars] {
    grid-column: 2 / -1; display: grid; grid-template-columns: subgrid;
    column-gap: var(--space-3); row-gap: var(--space-1); align-items: center;
  }
  [data-inf-tradeoff-bar-name] {
    font-family: var(--font-mono); font-size: 11px; text-transform: uppercase; color: var(--fg-3);
    white-space: nowrap;
  }
  [data-inf-tradeoff-bar] { display: flex; gap: 2px; height: 8px; }
  [data-inf-tradeoff-bar] > i { flex: 1; border-radius: 2px; background: var(--line-1); }
  [data-inf-tradeoff-bar] > i:first-child, [data-inf-tradeoff-bar="medium"] > i:nth-child(2),
  [data-inf-tradeoff-bar="high"] > i { background: var(--fg-2); }
  :is([data-inf-tradeoff-recommended], [data-inf-tradeoff-default]) [data-inf-tradeoff-bar] > i:first-child,
  :is([data-inf-tradeoff-recommended], [data-inf-tradeoff-default]) [data-inf-tradeoff-bar="medium"] > i:nth-child(2),
  :is([data-inf-tradeoff-recommended], [data-inf-tradeoff-default]) [data-inf-tradeoff-bar="high"] > i { background: var(--accent); }
  @container (max-width: 560px) {
    [data-inf-tradeoff-rows] { grid-template-columns: max-content minmax(0, 1fr); }
    [data-inf-tradeoff-rows] p, [data-inf-tradeoff-bars] { grid-column: 1 / -1; }
  }
`;
