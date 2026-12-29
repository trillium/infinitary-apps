import { type RefObject, useEffect, useState } from "react";
import { heightWithBars } from "../app/stage/fork_readingRoom";
import { useShellStore } from "../app/store";
import type { FrameMagazine } from "../plugins/frames/frameController";

/**
 * The card's own body scroller. Not the nearest ancestor that computes to
 * `overflow-y: auto`: an `overflow-x: hidden` box computes to it as well.
 */
const readingScroller = (from: HTMLElement): HTMLElement | null =>
  from.closest<HTMLElement>("[data-card-body]");

/**
 * What the frame is told with its width: whether the Two columns on wide cards
 * switch is on, always, so the bridge can follow the reading place before the
 * card is maximized, and the height of the area the body is read in, which the
 * bridge cuts a tall band of columns to (`FRAME_MAGAZINE_SCRIPT`). The height
 * is the card body's own with the bars in sight (`heightWithBars`), or the window's where the body sits in none,
 * and follows both while the card is maximized.
 */
export function useMagazineColumns(
  wrapper: RefObject<HTMLElement | null>,
  maximized: boolean | undefined,
): FrameMagazine | undefined {
  const columns = useShellStore((s) => s.magazineColumns);
  const [page, setPage] = useState(() => (typeof window === "undefined" ? 0 : window.innerHeight));
  const reading = columns && maximized === true;
  useEffect(() => {
    const box = wrapper.current;
    if (!reading || !box) return;
    const scroller = readingScroller(box);
    const read = () =>
      setPage(Math.round((scroller && heightWithBars(scroller)) || window.innerHeight));
    read();
    const watch = new ResizeObserver(read);
    if (scroller) watch.observe(scroller);
    window.addEventListener("resize", read);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", read);
    };
  }, [reading, wrapper]);
  return columns ? { columns: true, page } : undefined;
}
