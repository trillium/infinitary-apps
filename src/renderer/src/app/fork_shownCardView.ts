import type { CardView, ScreenMedia } from "@shared/fork_screenView";
import { useEffect, useRef } from "react";

/**
 * How this window views its shown card - its size and what it opened over the
 * window - lent by the card layer while it is up (docs/screens.md, "How a
 * screen views its card"), so this window's screen says it (./screenReport)
 * and a program's show sets it (./fork_screenMoves).
 */
export type ShownCardView = {
  cardId: string;
  read: () => CardView;
  /** Maximizes or restores the card for this visit; does nothing where the layout offers no size. */
  size: (maximized: boolean) => void;
  closeOpen: () => void;
  /** Opens the card's picture or diagram of that number; false when the card has none. */
  openPicture: (number: number) => Promise<boolean>;
};

let lent: (() => ShownCardView | null) | null = null;
const listeners = new Set<() => void>();

/** The card layer lends its view while it is mounted, null until a card is drawn at rest; the result takes it back. */
export function lendShownCardView(read: () => ShownCardView | null): () => void {
  lent = read;
  return () => {
    if (lent === read) lent = null;
  };
}

/** Whether a card layer is up to draw a card. */
export const cardStageUp = (): boolean => lent !== null;

/** The view lent for `cardId`; null while the stage shows another card, or has not drawn it yet. */
export function shownCardView(cardId: string | null): ShownCardView | null {
  const shown = lent?.() ?? null;
  return shown && shown.cardId === cardId ? shown : null;
}

export function cardViewMoved(): void {
  for (const listener of [...listeners]) listener();
}

export function onCardViewMoved(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

type OpenOver = { kind: ScreenMedia; close: () => void };
const over: OpenOver[] = [];

/** What stands open over the window from outside the shown card's body: a sent picture, a card's file. */
export function openOver(): OpenOver | undefined {
  return over.at(-1);
}

/** Counts a viewer as open over the window while `kind` names one; `close` takes it away. */
export function useOpenOver(kind: ScreenMedia | null, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!kind) return;
    const entry: OpenOver = { kind, close: () => latest.current() };
    over.push(entry);
    cardViewMoved();
    return () => {
      over.splice(over.indexOf(entry), 1);
      cardViewMoved();
    };
  }, [kind]);
}
