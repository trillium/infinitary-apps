import { TOP_BAR_HEIGHT } from "@shared/macWindowButtons";
import { useLayoutEffect, useMemo } from "react";
import { THREAD_STAGE_MARGIN } from "../../cards/threadGeometry";
import { isCardOverlayPage } from "../../overlay/overlayPage";
import { usePhoneLayout } from "../../phone/phoneLayout";
import type { ShellLayout } from "../shellLayout";
import type { CenterView } from "../stack";
import { useShellStore } from "../store";
import {
  COLUMN_GAP,
  CONVERSATION_COLUMN,
  type ColumnPlace,
  LIST_COLUMN,
  columnPlaces as usualColumnPlaces,
} from "./viewColumns";
import "./fork_zenFill.css";

/**
 * Zen's fill (FORK-905 part zen-fill, docs/renderer.md "Zen's fill"): with Zen on, the card and the message box take
 * the whole screen. `CardLayer` reads it through `useZenLayout`, `zenCardLayout` and `columnPlaces` here, so its own
 * lines stay small hooks (docs/testing/fork_pathway-check.md); the rest is `fork_zenFill.css`, keyed on
 * `html[data-zen-fill]`.
 */

/** The air between the screen's edges and the content, px. */
export const ZEN_EDGE = 16;

/**
 * Whether Zen fills: Zen is on and offered, the layout is no phone's, and the page is the window's own, since the
 * card overlay's page never takes the window's saved Zen (it marks no `data-zen`).
 */
export const fills = (zen: boolean, phone: boolean, overlay: boolean): boolean =>
  zen && !phone && !overlay;

/** What the layer has read this render, for `columnPlaces` below: whether Zen fills, and the screen's width. */
const now = { on: false, screen: 0 };

/**
 * The layout the card layer works from and whether Zen fills. In Zen the docks are folded, so the layout has none,
 * and `columnBand` counts from the whole screen. Marks `data-zen-fill` on the page, which the style sheet keys on.
 */
export function useZenLayout(layout: ShellLayout): [ShellLayout, boolean] {
  const zen = useShellStore((s) => s.zen && s.zenOffered);
  const phone = usePhoneLayout();
  const on = fills(zen, phone, isCardOverlayPage());
  now.on = on;
  now.screen = layout.windowWidth;
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--top-bar-height", `${TOP_BAR_HEIGHT}px`);
    root.toggleAttribute("data-zen-fill", on);
    return () => root.removeAttribute("data-zen-fill");
  }, [on]);
  const folded = useMemo(
    () => (on ? { ...layout, left: 0, right: 0, railsWidth: 0, panelsWidth: 0 } : layout),
    [on, layout],
  );
  return [folded, on];
}

/**
 * The stage a card is placed in under Zen: the room its columns leave, or the screen; none outside Zen, where the
 * usual stage stands.
 */
export function zenCardLayout(
  on: boolean,
  layout: ShellLayout,
  views: readonly CenterView[] | null,
): ShellLayout | undefined {
  if (!on) return undefined;
  const card = views
    ? (zenColumnPlaces(views, layout.windowWidth).find((place) => place.view === "stack")?.width ??
      0)
    : layout.windowWidth - 2 * ZEN_EDGE;
  return { ...layout, windowWidth: card + THREAD_STAGE_MARGIN };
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

/** `columnPlaces`, as Zen's fill places them while it fills (the card layer imports this one). */
export function columnPlaces(views: readonly CenterView[], card: number): ColumnPlace[] {
  return now.on ? zenColumnPlaces(views, now.screen) : usualColumnPlaces(views, card);
}
