/**
 * The tracks that move hats with their words (docs/hats.md, "Following a
 * scroll"). A track belongs to one scroller and sits inside the tracks of the
 * scrollers around it. Its hats are drawn where their words are in the
 * scroller's whole content, and a scroll-driven animation moves the track by
 * the scroller's scroll, cut to the scroller's box. The browser runs that
 * animation on the thread that scrolls, so a hat and its word move in one
 * drawn frame however busy the page is; a listener for the scroll hears of it
 * a frame or more after the words moved.
 *
 * The tracks live in the overlay's shadow tree and the hats are slotted into
 * them, for two reasons: the overlay's hats stay one flat list, so a hat that
 * changes track keeps its element; and `document.getAnimations()` leaves out a
 * shadow tree's animations, which here never finish, so code that waits for
 * the window's motion to end is not held by them.
 */

/** A scroller that carries a word, and its own scroll when the word's hat was measured. */
export type Carrier = { scroller: HTMLElement; left: number; top: number };

/** A hat to draw: the scrollers that carry it, and how far its drawing reaches above its word. */
export type Carried = { carriers: readonly Carrier[]; reach: number };

type Axis = "x" | "y";

/** What TypeScript's DOM types lack of scroll timelines. */
type ScrollTimelineMaker = new (options: { source: Element; axis: Axis }) => AnimationTimeline;
type RangedOptions = KeyframeAnimationOptions & { rangeStart?: string; rangeEnd: string };
type RangedAnimation = Animation & { rangeEnd?: { offset?: { unit?: string } } | string };

const timelineMaker = () =>
  (window as { ScrollTimeline?: ScrollTimelineMaker }).ScrollTimeline ?? null;

/**
 * Whether this browser moves an element by a scroller's pixels: the web view
 * may be open in one that lacks scroll timelines, or that has them and drops
 * a range in pixels, and there the hats move on the scroll event alone.
 */
export function scrollMovesTracks(): boolean {
  const ScrollTimeline = timelineMaker();
  if (!ScrollTimeline) return false;
  const options: RangedOptions = {
    timeline: new ScrollTimeline({ source: document.documentElement, axis: "y" }),
    rangeEnd: "1px",
  };
  const probe = document.createElement("div").animate(null, options) as RangedAnimation;
  const end = probe.rangeEnd;
  probe.cancel();
  return typeof end === "object" && end.offset?.unit === "px";
}

/**
 * The scroll one animation covers, in pixels. Its progress is a 32-bit float
 * in the compositor, so a span much longer than this would place a hat by
 * visible steps; a scroller longer than this moves to a new span as it goes.
 */
const SPAN_PX = 200_000;

type Run = { animation: Animation; from: number; sign: 1 | -1 };

type Track = {
  scroller: HTMLElement;
  parent: Track | null;
  clip: HTMLElement;
  mover: HTMLElement;
  reach: number;
  runs: Partial<Record<Axis, Run>>;
};

const ids = new WeakMap<Element, number>();
let lastId = 0;

function idOf(scroller: Element): number {
  let id = ids.get(scroller);
  if (id === undefined) {
    lastId += 1;
    id = lastId;
    ids.set(scroller, id);
  }
  return id;
}

/** The slot of the track these scrollers make, or none for a word no scroller carries. */
export function trackSlot(carriers: readonly Carrier[]): string | undefined {
  return carriers.length > 0 ? carriers.map(({ scroller }) => idOf(scroller)).join("-") : undefined;
}

/** How far a place in the window was from the same place in the scrollers' content when they were read. */
export function inContent(carriers: readonly Carrier[]): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (const { left, top } of carriers) {
    x += left;
    y += top;
  }
  return { x, y };
}

/** Which way an axis at its start counts: a right-to-left box and a column laid out from its end scroll into negative numbers. */
function signAtStart(scroller: HTMLElement, axis: Axis): 1 | -1 {
  const { direction, display, flexDirection } = getComputedStyle(scroller);
  if (axis === "x") return direction === "rtl" ? -1 : 1;
  return display.endsWith("flex") && flexDirection === "column-reverse" ? -1 : 1;
}

/** Keeps an axis of a track moving with its scroller: a scroll timeline counts pixels from the start, whichever way they go. */
function drive({ scroller, mover, runs }: Track, axis: Axis): void {
  const ScrollTimeline = timelineMaker();
  const room =
    axis === "y"
      ? scroller.scrollHeight - scroller.clientHeight
      : scroller.scrollWidth - scroller.clientWidth;
  if (!ScrollTimeline || room <= 0) return;
  const at = axis === "y" ? scroller.scrollTop : scroller.scrollLeft;
  const run = runs[axis];
  const offset = Math.abs(at);
  const sign = at > 0 ? 1 : at < 0 ? -1 : (run?.sign ?? signAtStart(scroller, axis));
  const inSpan =
    run !== undefined &&
    (run.from === 0 || offset >= run.from + SPAN_PX / 4) &&
    offset <= run.from + (SPAN_PX * 3) / 4;
  if (inSpan && run.sign === sign) return;
  run?.animation.cancel();
  const from = offset <= SPAN_PX / 2 ? 0 : Math.round(offset - SPAN_PX / 2);
  const to = from + SPAN_PX;
  // One property an axis, so neither animation replaces the other.
  const keyframes: PropertyIndexedKeyframes =
    axis === "y"
      ? { translate: [`0 ${-sign * from}px`, `0 ${-sign * to}px`] }
      : { transform: [`translateX(${-sign * from}px)`, `translateX(${-sign * to}px)`] };
  // The range takes strings: Chromium drops a CSSNumericValue here and runs over the whole scroll instead.
  const options: RangedOptions = {
    timeline: new ScrollTimeline({ source: scroller, axis }),
    rangeStart: `${from}px`,
    rangeEnd: `${to}px`,
    fill: "both",
  };
  runs[axis] = { animation: mover.animate(keyframes, options), from, sign };
}

/** Cuts a track to its scroller's box, with room above for the hats of the first line. */
function cut({ scroller, parent, clip, reach }: Track): void {
  const box = scroller.getBoundingClientRect();
  let x = 0;
  let y = 0;
  for (let at = parent; at; at = at.parent) {
    x += at.scroller.scrollLeft;
    y += at.scroller.scrollTop;
  }
  const edges = [box.top + y - reach, box.right + x + reach, box.bottom + y, box.left + x - reach];
  const path = `rect(${edges.map((edge) => `${edge}px`).join(" ")})`;
  if (clip.style.clipPath !== path) clip.style.clipPath = path;
}

function layerBox(): HTMLElement {
  const box = document.createElement("div");
  box.style.cssText = "position:absolute;left:0;top:0";
  return box;
}

class HatTracks {
  private readonly tracks = new Map<string, Track>();

  constructor(private readonly root: ShadowRoot) {
    // What no scroller carries, and the overlay's status line, stays where the window puts it.
    // It is last, so the status line covers the hats of every track.
    root.append(document.createElement("slot"));
  }

  /** Makes the tracks these hats are slotted into and lets the others go; `follow` then puts them over their scrollers. */
  draw(carried: readonly Carried[]): void {
    const reaches = new Map<string, number>();
    for (const { carriers, reach } of carried) {
      for (let depth = 1; depth <= carriers.length; depth++) {
        const slot = this.track(carriers.slice(0, depth));
        reaches.set(slot, Math.max(reaches.get(slot) ?? 0, reach));
      }
    }
    for (const [slot, track] of this.tracks) {
      const reach = reaches.get(slot);
      if (reach === undefined) {
        track.clip.remove();
        this.tracks.delete(slot);
      } else track.reach = reach;
    }
  }

  /** Keeps every track over its scroller's box and scroll as they are now. */
  follow(): void {
    for (const track of this.tracks.values()) {
      cut(track);
      drive(track, "y");
      drive(track, "x");
    }
  }

  private track(carriers: readonly Carrier[]): string {
    const slot = trackSlot(carriers) ?? "";
    const last = carriers[carriers.length - 1];
    if (!last || this.tracks.has(slot)) return slot;
    const parent = this.tracks.get(trackSlot(carriers.slice(0, -1)) ?? "") ?? null;
    const clip = layerBox();
    const mover = layerBox();
    const words = document.createElement("slot");
    words.name = slot;
    mover.append(words);
    clip.append(mover);
    (parent?.mover ?? this.root).prepend(clip);
    this.tracks.set(slot, { scroller: last.scroller, parent, clip, mover, reach: 0, runs: {} });
    return slot;
  }
}

const made = new WeakMap<HTMLElement, HatTracks>();

/** The tracks of an overlay, one set for each element that is the overlay. */
export function hatTracks(overlay: HTMLElement): HatTracks {
  let tracks = made.get(overlay);
  if (!tracks) {
    tracks = new HatTracks(overlay.attachShadow({ mode: "open" }));
    made.set(overlay, tracks);
  }
  return tracks;
}
