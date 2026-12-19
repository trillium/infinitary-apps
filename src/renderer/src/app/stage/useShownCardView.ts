import { type CardView, type CardViewAsk, scrollPlace } from "@shared/screens";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { holdReadingAnchor } from "../../cards/cardMaximize";
import { numberedPictures } from "../../cards/numberedPictures";
import { cardViewMoved, lendShownCardView, openOver, type ShownCardView } from "../shownCardView";
import type { CardViewers } from "./cardViewers";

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
  viewers,
  hold,
  resize,
}: {
  shell: RefObject<HTMLElement | null>;
  /** The card drawn at rest on the stage; undefined until it is, and while another view rests there. */
  cardId: string | undefined;
  maximized: boolean;
  viewers: Pick<CardViewers, "open" | "openPictures" | "close">;
  /** Lets go of the reading place held since the last change of size or ask (`holdReadingAnchor`). */
  hold: RefObject<(() => void) | null>;
  /** Maximizes or restores the card, ending at `place` (0 to 1) when one is given. */
  resize: (maximized: boolean, place: number | undefined) => void;
}): void {
  const latest = useRef(viewers);
  latest.current = viewers;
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
      open: viewers.open ?? (kept ? { kind: kept.kind } : null),
    };
  };
  const view = (ask: CardViewAsk) => {
    const turn = ++asked.current;
    if (!cardId) return;
    if (ask.picture === null) {
      openOver()?.close();
      viewers.close();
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
      if (latest.current.open?.kind === "part") latest.current.close();
      latest.current.openPictures({ ...set, cardId, asked: turn }, opener);
    });
  };

  const lent = useRef<ShownCardView | null>(null);
  lent.current = cardId ? { cardId, read, view } : null;
  useLayoutEffect(() => lendShownCardView(() => lent.current), []);

  const { open } = viewers;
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
