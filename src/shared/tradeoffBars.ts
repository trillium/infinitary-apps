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
 * headings draws this way, two included.
 */
export const barsChart: TradeoffDrawing = (table: TradeoffTable, own: boolean): string => {
  const options = table.rows.map((row) => {
    const bars = table.headings.map(
      (heading, i) =>
        `<span data-inf-tradeoff-bar-name>${escapeHtml(heading)}</span><span data-inf-tradeoff-bar="${row.levels[i] ?? "low"}"><i></i><i></i><i></i></span>`,
    );
    return `<div${pickAttributes(row)}><p>${optionWords(row, own)}</p><span data-inf-tradeoff-bars>${bars.join("")}</span></div>`;
  });
  return `<div data-inf-tradeoff-chart="bars" aria-hidden="true"><div data-inf-tradeoff-rows>${options.join("")}</div></div>`;
};

/** The drawing a choice names: the bars, or nothing for the plane and radar the chart draws on its own. */
export function tradeoffDrawing(chart: TradeoffChart): TradeoffDrawing | undefined {
  return chart === "bars" ? barsChart : undefined;
}

/** The markup with each sound tradeoff table drawn the way `chart` names. */
export function withChosenTradeoffCharts(html: string, chart: TradeoffChart): string {
  return withTradeoffCharts(html, tradeoffDrawing(chart));
}
