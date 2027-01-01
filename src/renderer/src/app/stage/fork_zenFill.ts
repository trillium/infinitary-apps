import { usePhoneLayout } from "../../phone/phoneLayout";
import type { CenterView } from "../stack";
import { useShellStore } from "../store";
import { COLUMN_GAP, CONVERSATION_COLUMN, type ColumnPlace, LIST_COLUMN } from "./viewColumns";
import "./fork_zenFill.css";

/**
 * Zen's fill (FORK-905 part zen-fill, docs/renderer.md "Zen mode"): under `html[data-zen]` the card and the message
 * box take the whole screen. The pure arithmetic lives here, away from the DOM, as `viewColumns.ts` keeps its own.
 */

/** The air between the screen's edges and the content, px. */
export const ZEN_EDGE = 16;
/** The card's top and foot air, and the air between the card and the message box above it, px. */
export const ZEN_BOX_AIR = 24;

/** Whether this window is in Zen and draws the fill: a phone's layout never does. */
export function useZenFill(): boolean {
  const zen = useShellStore((s) => s.zen && s.zenOffered);
  const phone = usePhoneLayout();
  return zen && !phone;
}

/**
 * The columns' places in px from the screen's centre to each column's left edge: the list or the conversation
 * stands at its screen edge, 16 px in, and the card takes the room between them (`columnPlaces` centres a card
 * of its own width instead).
 */
export function zenColumnPlaces(views: readonly CenterView[], screen: number): ColumnPlace[] {
  const side = (view: CenterView) =>
    view === "list" ? LIST_COLUMN : view === "conversation" ? CONVERSATION_COLUMN : 0;
  const sides = views.filter((view) => view !== "stack");
  const card =
    screen - 2 * ZEN_EDGE - sides.reduce((sum, view) => sum + side(view) + COLUMN_GAP, 0);
  let left = -screen / 2 + ZEN_EDGE;
  return views.map((view) => {
    const width = view === "stack" ? card : side(view);
    const place = { view, left, width };
    left += width + COLUMN_GAP;
    return place;
  });
}

/**
 * The card layer's `--card-max-height` in Zen: the screen less the top air, the room the message box and its air
 * hold (`--zen-foot`, fork_zenFill.css), and the stack's lane when it draws one.
 */
export const zenHeight = (lane: number): string =>
  `calc(100dvh - ${ZEN_EDGE}px - var(--zen-foot)${lane > 0 ? ` - ${lane}px` : ""})`;
