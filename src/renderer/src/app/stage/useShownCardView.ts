import { isDrawingSource } from "@shared/cardPictures";
import type { FramePicture } from "@shared/plugins/bridge";
import { type CardView, type CardViewAsk, scrollPlace } from "@shared/screens";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { holdReadingAnchor } from "../../cards/cardMaximize";
import { numberedPictures } from "../../cards/numberedPictures";
import { cardViewMoved, lendShownCardView, openOver, type ShownCardView } from "../shownCardView";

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

/** How long the card's scroll and size must rest before its place is said, in milliseconds: one scroll is one word. */
const REST_MS = 250;

const SHOWN_BODY = ':scope > [data-stage-entry="shown"] [data-card-body]';

/**
 * Lends how the shown card is viewed to this window's screen (docs/screens.md,
 * "How a screen views its card"), says each time it came to rest somewhere
 * else, and views it as a program asks: its size first, then its place, held
 * while the body reflows at the new width, then the picture over it.
 */
export function useShownCardView({
  shell,
  cardId,
  maximized,
  open,
  viewers,
  hold,
  resize,
}: {
  shell: RefObject<HTMLElement | null>;
  /** The card drawn at rest on the stage; undefined until it is, and while another view rests there. */
  cardId: string | undefined;
  maximized: boolean;
  /** What the card layer has open over the card (`openOverCard`). */
  open: CardView["open"];
  /** Set by the card layer at each drawing; read when an ask comes. */
  viewers: RefObject<ShownViewers | null>;
  /** Lets go of the reading place held since the last change of size or ask (`holdReadingAnchor`). */
  hold: RefObject<(() => void) | null>;
  /** Maximizes or restores the card, ending at `place` (0 to 1) when one is given. */
  resize: (maximized: boolean, place: number | undefined) => void;
}): void {
  const latestOpen = useRef(open);
  latestOpen.current = open;
  const asked = useRef(0);
  const body = () => shell.current?.querySelector<HTMLElement>(SHOWN_BODY) ?? null;

  const read = (): CardView => {
    const scroller = body();
    const kept = openOver();
    return {
      maximized,
      scroll: scroller
        ? scrollPlace(scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight)
        : null,
      open: open ?? (kept ? { kind: kept.kind } : null),
    };
  };
  const view = (ask: CardViewAsk) => {
    const turn = ++asked.current;
    if (!cardId) return;
    if (ask.picture === null) {
      openOver()?.close();
      viewers.current?.close();
    }
    if (ask.maximized !== undefined && ask.maximized !== maximized)
      resize(ask.maximized, ask.scroll);
    else if (ask.scroll !== undefined) {
      hold.current?.();
      const scroller = body();
      if (scroller) hold.current = holdReadingAnchor(scroller, { at: "place", place: ask.scroll });
    }
    if (typeof ask.picture !== "number") return;
    // The window's own focus, since no press in the card opens it: closing gives it back there.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    void numberedPictures(cardId, ask.picture).then((set) => {
      if (!set || asked.current !== turn || lent.current?.cardId !== cardId) return;
      openOver()?.close();
      if (latestOpen.current?.kind === "part") viewers.current?.close();
      viewers.current?.openPictures({ ...set, cardId, asked: turn }, opener);
    });
  };

  const lent = useRef<ShownCardView | null>(null);
  lent.current = cardId ? { cardId, read, view } : null;
  useLayoutEffect(() => lendShownCardView(() => lent.current), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each names a change of the view to say
  useEffect(cardViewMoved, [cardId, maximized, open?.kind, open?.number, open?.of]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a card newly at rest has a body of its own to follow
  useEffect(() => {
    const stage = shell.current;
    if (!cardId || !stage) return;
    let timer: number | undefined;
    const moved = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(cardViewMoved, REST_MS);
    };
    const scrolled = (event: Event) => {
      if (event.target === body()) moved();
    };
    // A scroll does not bubble, and the body is drawn again with a revision: the stage hears every one as it goes down.
    stage.addEventListener("scroll", scrolled, { capture: true, passive: true });
    const sizes = new ResizeObserver(moved);
    const follow = () => {
      sizes.disconnect();
      const scroller = body();
      if (!scroller) return;
      sizes.observe(scroller);
      for (const content of scroller.children) sizes.observe(content);
    };
    follow();
    const drawn = new MutationObserver(follow);
    const entry = stage.querySelector(':scope > [data-stage-entry="shown"]');
    if (entry) drawn.observe(entry, { childList: true, subtree: true });
    return () => {
      window.clearTimeout(timer);
      stage.removeEventListener("scroll", scrolled, { capture: true });
      sizes.disconnect();
      drawn.disconnect();
    };
  }, [cardId]);
}
