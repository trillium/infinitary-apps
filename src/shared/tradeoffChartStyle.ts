import { z } from "zod";

/**
 * How a card draws its tradeoff tables (docs/card-authoring.md, "The
 * tradeoff chart"; Settings, Appearance, Tradeoff charts): `bars` gives each
 * option a bar per heading (`src/shared/tradeoffBars.ts`), and `radar` is the
 * plane for two headings and a radar per option for three or more. The
 * choice is the reader's alone: the table an author writes is the same for
 * both, so a crewmate never learns which one the captain sees.
 */
export const TRADEOFF_CHARTS = ["bars", "radar"] as const;
export const tradeoffChartSchema = z.enum(TRADEOFF_CHARTS);
export type TradeoffChart = z.infer<typeof tradeoffChartSchema>;

/**
 * What a window with nothing chosen draws, and what each reader without a look
 * names when it draws a card: a phone, a shared card, a client copy, a client's
 * answer page and Infinitary Listen.
 */
export const DEFAULT_TRADEOFF_CHART: TradeoffChart = "bars";
