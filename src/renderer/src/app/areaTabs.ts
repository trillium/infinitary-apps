import { useEffect } from "react";
import { type CenterView, centerView, sideBySide } from "./stack";
import { focusedColumn, lastColumn } from "./stage/columnFocus";
import type { ShellState } from "./store";

/**
 * The tabs of the area the keyboard is in, past a task card's own strip
 * (`../cards/taskTabs.ts`): the conversation's Everything and Cards, and
 * the Settings tabs. While "Next tab follows the view" is on, Next tab and
 * Previous tab step these where the keyboard is in their area, and the task
 * card's strip everywhere else (docs/view-follow.md, "Next tab and Previous
 * tab"). The window title names the shown one (`./windowTitle.ts`). Each
 * area lends its tabs while it is drawn, as a task card lends its strip;
 * window memory, kept off the store since nothing is saved.
 */

export type AreaTab = { id: string; label: string };

export type AreaTabs = {
  tabs: readonly AreaTab[];
  /** The place of the tab shown now in `tabs`. */
  shown: number;
  /** Shows the tab at that place, as pressing it does. */
  choose: (index: number) => void;
};

export type TabArea = "conversation" | "settings";

/**
 * Every lend of each area, newest last: an outgoing drawing's lend is still
 * here while the incoming one lends its own, and the newest speaks.
 */
const lent: Record<TabArea, AreaTabs[]> = { conversation: [], settings: [] };
const watchers = new Set<() => void>();

function changed(): void {
  for (const watcher of watchers) watcher();
}

/** Lends an area's tabs until the returned function takes them back. */
export function lendAreaTabs(area: TabArea, tabs: AreaTabs): () => void {
  lent[area].push(tabs);
  changed();
  return () => {
    const at = lent[area].indexOf(tabs);
    if (at < 0) return;
    lent[area].splice(at, 1);
    changed();
  };
}

/** The tabs that speak for an area now, or undefined while it lends none. */
export const lentAreaTabs = (area: TabArea): AreaTabs | undefined => lent[area].at(-1);

/** Calls `watcher` whenever an area's tabs are lent or taken back. */
export function watchAreaTabs(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

/**
 * Lends `tabs` while the component is drawn; null lends nothing. Pass a
 * value kept between drawings (`useMemo`): a new one lends again.
 */
export function useLentAreaTabs(area: TabArea, tabs: AreaTabs | null): void {
  useEffect(() => (tabs ? lendAreaTabs(area, tabs) : undefined), [area, tabs]);
}

export type WindowPlace = "settings" | CenterView;

export type PlaceState = Pick<ShellState, "view" | "cards" | "heldBackCardIds" | "records"> &
  Partial<Pick<ShellState, "conversation" | "cardView" | "listOpen" | "viewBand">>;

/**
 * The side-by-side column the keyboard is in, or the one it was last in
 * while focus is outside them all, such as in the message box or command
 * search.
 */
export const keyboardColumn = (): CenterView | null => focusedColumn() ?? lastColumn();

/**
 * Where the keyboard is: Settings, or the view the home's stage shows; with
 * views side by side, the column the keyboard is in or was last in, read
 * from focus only then (`column`), the stack before it reached one.
 */
export function windowPlaceOf(
  s: PlaceState,
  column: () => CenterView | null = keyboardColumn,
): WindowPlace {
  if (s.view === "settings") return "settings";
  if (sideBySide(s)) return column() ?? "stack";
  return centerView(s);
}

export type AreaTabState = PlaceState & Partial<Pick<ShellState, "nextTabFollowsView">>;

/**
 * The move Next tab (`dir` 1) or Previous tab (-1) makes in the area the
 * keyboard is in, going round at either end, or null where the task card's
 * strip answers instead: the switch is off, the area lends no tabs, or it
 * has only one. Both the command and its refusal read this one answer.
 */
export function areaTabStep(
  s: AreaTabState,
  dir: 1 | -1,
  column: () => CenterView | null = keyboardColumn,
): (() => void) | null {
  if (s.nextTabFollowsView === false) return null;
  const place = windowPlaceOf(s, column);
  const area = place === "settings" || place === "conversation" ? place : null;
  const tabs = area ? lentAreaTabs(area) : undefined;
  if (!tabs || tabs.tabs.length < 2) return null;
  const count = tabs.tabs.length;
  const to = (((tabs.shown + dir) % count) + count) % count;
  return () => tabs.choose(to);
}
