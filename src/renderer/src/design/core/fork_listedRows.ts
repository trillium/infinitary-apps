import { type RefObject, useLayoutEffect } from "react";

/**
 * What a long list that draws only the rows near its box (./windowedRows.ts)
 * lends the card mini-map, which has nothing to read for the rest
 * (docs/renderer.md, "The card mini-map"): which rows it holds, which of
 * them are drawn, and the height each counts at.
 */

/** The color a guessed shape takes, by what it stands for; the map reads the theme's own (`inksOf`, cards/fork_cardMiniMapRead.ts). */
export type ShapeInk = "strong" | "quiet" | "accent" | "line" | "bubble" | "raised";

/** `[start, top, width, height, kind, ink]`, in px from the row's top at its reading side's edge. */
export type GuessedShape = [number, number, number, number, number, ShapeInk];
export type RowGuess = { height: number; shapes: GuessedShape[] };

/**
 * A list's store of measured heights (`measured`, ./windowedRows.ts) that
 * answers for a row not drawn yet with the height guessed from its record,
 * so the list stands near its true height before its rows draw.
 */
export class RowHeights extends Map<string, number> {
  guess: (key: string) => RowGuess | null = () => null;

  override get(key: string): number | undefined {
    return super.get(key) ?? this.guess(key)?.height;
  }
}

export type ListedRows = {
  keys: readonly string[];
  /** The rows drawn, `start` up to but not including `end`; a space stands for those above and one for those below. */
  start: number;
  end: number;
  gap: number;
  /** What a row that `heights` cannot answer for counts at. */
  estimate: number;
  heights: Map<string, number>;
};

const listed = new WeakMap<Element, ListedRows>();

/** The rows of `list`, while it draws only some of them. */
export const rowsListedIn = (list: Element): ListedRows | undefined => listed.get(list);

/** Lends the map the rows `list` stands for, each time they are drawn. */
export function useListedRows(list: RefObject<HTMLElement | null>, rows: ListedRows): void {
  useLayoutEffect(() => {
    if (list.current) listed.set(list.current, rows);
  });
}
