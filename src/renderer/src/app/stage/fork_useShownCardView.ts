import { isDrawingSource } from "@shared/cardPictures";
import type { CardView } from "@shared/fork_screenView";
import type { FramePicture } from "@shared/plugins/bridge";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { numberedPictures } from "../../cards/fork_numberedPictures";
import {
  cardViewMoved,
  lendShownCardView,
  openOver,
  type ShownCardView,
} from "../fork_shownCardView";

/** How the card layer opens a numbered picture of the shown card for a program, and closes what is open over it. */
export type ShownViewers = {
  openPictures: (
    set: { index: number; pictures: FramePicture[]; cardId: string; asked: number },
    opener: HTMLElement | null,
  ) => void;
  close: () => void;
};

/**
 * What the card layer has open over the shown card, as its screen says it:
 * a part full screen, a log, a recording, or the picture or diagram at `at`
 * in the viewer's set.
 */
export function openOverCard(
  viewing: { pictures: FramePicture[]; log?: unknown; demo?: unknown } | null,
  expanding: object | null,
  at: number,
): CardView["open"] {
  if (expanding) return { kind: "part" };
  if (!viewing) return null;
  if (viewing.log) return { kind: "log" };
  if (viewing.demo) return { kind: "recording" };
  const picture = viewing.pictures[at];
  return {
    kind: picture && isDrawingSource(picture.src) ? "diagram" : "picture",
    ...(picture?.number !== undefined && picture.count !== undefined
      ? { number: picture.number, of: picture.count }
      : {}),
  };
}

/** How long a card's words reflow after a change of size before the place in them is said again, in milliseconds. */
const REFLOW_MS = 400;

/**
 * Lends how the shown card is viewed to this window's screen and to a
 * program's show (docs/screens.md, "How a screen views its card"), and says
 * each change of it.
 */
export function useShownCardView({
  cardId,
  maximized,
  open,
  viewers,
  resize,
}: {
  /** The card drawn at rest on the stage; undefined until it is, and while another view rests there. */
  cardId: string | undefined;
  maximized: boolean;
  /** What the card layer has open over the card (`openOverCard`). */
  open: CardView["open"];
  /** Set by the card layer at each drawing; read when an ask comes. */
  viewers: RefObject<ShownViewers | null>;
  resize: (maximized: boolean) => void;
}): void {
  const latestOpen = useRef(open);
  latestOpen.current = open;
  const asked = useRef(0);
  const lent = useRef<ShownCardView | null>(null);

  const closeOpen = () => {
    asked.current += 1;
    openOver()?.close();
    viewers.current?.close();
  };
  const openPicture = async (number: number): Promise<boolean> => {
    if (!cardId) return false;
    const turn = ++asked.current;
    // The window's own focus, since no press in the card opens it: closing gives it back there.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const set = await numberedPictures(cardId, number);
    if (!set) return false;
    // A newer ask, or another card in front, takes this one's place.
    if (asked.current !== turn || lent.current?.cardId !== cardId) return true;
    openOver()?.close();
    if (latestOpen.current?.kind === "part") viewers.current?.close();
    viewers.current?.openPictures({ ...set, cardId, asked: turn }, opener);
    return true;
  };
  const read = (): CardView => {
    const kept = openOver();
    return { maximized, open: open ?? (kept ? { kind: kept.kind } : null) };
  };

  lent.current = cardId ? { cardId, read, size: resize, closeOpen, openPicture } : null;
  useLayoutEffect(() => lendShownCardView(() => lent.current), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each names a change of the view to say
  useEffect(cardViewMoved, [cardId, maximized, open?.kind, open?.number, open?.of]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new size reflows the words, which moves the place with no scroll
  useEffect(() => {
    const timer = window.setTimeout(cardViewMoved, REFLOW_MS);
    return () => window.clearTimeout(timer);
  }, [maximized]);
}
