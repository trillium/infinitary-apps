import { escapeHtml } from "./cardBodyMarkup";
import {
  optionWords,
  pickAttributes,
  type TradeoffDrawing,
  type TradeoffTable,
  withTradeoffCharts,
} from "./tradeoffChart";
import type { TradeoffChart } from "./tradeoffChartStyle";

/**
 * The tradeoff chart drawn as bars (docs/card-authoring.md, "The tradeoff
 * chart"; the captain's ask to see the radar as a horizontal bar chart):
 * each option once, in the table's order, its words beside one bar per
 * heading. A bar has three steps, filled up to the option's level, so low is
 * a third, medium two thirds and high the whole bar, and every option's bars
 * start at one edge and line up under the same headings. A chart too narrow
 * for words and bars side by side, as on a phone, puts the bars under the
 * words (the frame stylesheet's `TRADEOFF_BARS_STYLE`). Any count of
 * headings draws this way, two included. Each heading's name is a block of
 * its own, so the Vim cursor and Find in this card read two names as two
 * words rather than one run together, as "fastUser".
 */
const barsChart: TradeoffDrawing = (table: TradeoffTable, own: boolean): string => {
  const options = table.rows.map((row) => {
    const bars = table.headings.map(
      (heading, i) =>
        `<div data-inf-tradeoff-bar-name>${escapeHtml(heading)}</div><span data-inf-tradeoff-bar="${row.levels[i] ?? "low"}"><i></i><i></i><i></i></span>`,
    );
    return `<div${pickAttributes(row)}><p>${optionWords(row, own)}</p><div data-inf-tradeoff-bars>${bars.join("")}</div></div>`;
  });
  return `<div data-inf-tradeoff-chart="bars" aria-hidden="true"><div data-inf-tradeoff-rows>${options.join("")}</div></div>`;
};

/** The markup with each sound tradeoff table drawn the way `chart` names; Radar is the chart's own drawing. */
export function withChosenTradeoffCharts(html: string, chart: TradeoffChart): string {
  return withTradeoffCharts(html, chart === "bars" ? barsChart : undefined);
}
