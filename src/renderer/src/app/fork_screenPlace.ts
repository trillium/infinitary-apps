import {
  type At,
  headingInView,
  headingNamed,
  type Place,
  roundFraction,
  scrollTopFor,
} from "@shared/fork_screenMoves";
import { shownStageEntry, useCardFind } from "../cards/cardFind";
import { readingAnchor } from "../cards/cardMaximize";
import { prefersReducedMotion } from "../character/reducedMotion";
import { controllerOf } from "../plugins/frames/frameFocus";

/**
 * Where the person is in the front card or record, and how a program moves
 * them to a point (docs/screens.md, "Moving what a screen shows"). The fraction
 * and the scroll act on the one scroller that holds the reading area, so it is
 * the same place whether the card's words are in the window or in a card page's
 * frame; the headings of a framed body come through Find in this card's frame
 * route (`FRAME_FIND_SCRIPT`).
 */

export type Reading = { entry: HTMLElement; scroller: HTMLElement | null };

/** A heading of the front entry, where to find it again, and how far down it is. */
export type Heading = {
  text: string;
  level: number;
  anchor?: string;
  /** The top of the heading as a fraction of everything the scroller holds; absent while a closed section hides it. */
  fraction?: number;
} & (
  | { source: "window"; element: HTMLElement }
  | {
      source: "frame";
      frame: HTMLIFrameElement;
      /** The find read its span is counted in, which a mark names; 0 for a heading read with the page's finding left as it is. */
      seq: number;
      start: number;
      end: number;
      top: number | undefined;
    }
);

const HEADINGS = "h1,h2,h3,h4,h5,h6";
const SCAN_LIMIT = 4000;

function scrolls(element: HTMLElement): boolean {
  const overflow = getComputedStyle(element).overflowY;
  return (
    (overflow === "auto" || overflow === "scroll") &&
    element.scrollHeight > element.clientHeight + 1
  );
}

/** The shown entry and the scroller that holds its reading area: the tallest one that scrolls. */
export function readingOf(): Reading | null {
  const entry = shownStageEntry();
  if (!entry) return null;
  let best: HTMLElement | null = scrolls(entry) ? entry : null;
  let seen = 0;
  for (const element of entry.querySelectorAll<HTMLElement>("*")) {
    if (++seen > SCAN_LIMIT) break;
    if (scrolls(element) && (!best || element.clientHeight > best.clientHeight)) best = element;
  }
  return { entry, scroller: best };
}

/** How far down the scroller is: its edges as fractions of what it holds, and whether it is at the end. */
export function placeOf(scroller: HTMLElement | null): Omit<Place, "heading"> {
  if (!scroller) return { top: 0, bottom: 1, at_end: true };
  const height = scroller.clientHeight;
  const total = scroller.scrollHeight;
  const atEnd =
    readingAnchor({ top: scroller.scrollTop, height, scrollHeight: total }).at === "end";
  const top = total > 0 ? (atEnd ? total - height : scroller.scrollTop) / total : 0;
  return {
    top: roundFraction(top),
    bottom: roundFraction(total > 0 ? (scroller.scrollTop + height) / total : 1),
    at_end: atEnd || total <= height + 1,
  };
}

function fractionOf(
  scroller: HTMLElement,
  from: Element,
  offset: number,
  scale: number,
): number | undefined {
  if (scroller.scrollHeight <= 0) return undefined;
  const top = from.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  return roundFraction((top + scroller.scrollTop + offset * scale) / scroller.scrollHeight);
}

/**
 * Every heading of the front entry in reading order: the window's own, then
 * each frame's. Only `toMark` takes a frame's find over, so its headings can be
 * marked: a page holds one finding at a time, and a read for a place alone must
 * not end a section move or a lit phrase (src/renderer/src/cards/cardSection.ts).
 */
export async function headingsOf(
  reading: Reading,
  { toMark = false, withAnchors = false } = {},
): Promise<Heading[]> {
  const found: Heading[] = [];
  const scroller = reading.scroller ?? reading.entry;
  for (const element of reading.entry.querySelectorAll<HTMLElement>(HEADINGS)) {
    const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!text || element.closest("[data-card-find]")) continue;
    const drawn = element.checkVisibility();
    const fraction = drawn ? fractionOf(scroller, element, 0, 1) : undefined;
    found.push({
      source: "window",
      element,
      text: text.slice(0, 200),
      level: Number(element.tagName.charAt(1)),
      ...(element.id ? { anchor: element.id } : {}),
      ...(fraction !== undefined ? { fraction } : {}),
    });
  }
  for (const frame of reading.entry.querySelectorAll<HTMLIFrameElement>("iframe")) {
    const controller = controllerOf(frame);
    if (!controller) continue;
    // The person's open Find keeps its finding even from a scroll to a heading.
    const read = toMark && !useCardFind.getState().open ? await controller.findRead() : undefined;
    const list = read
      ? controller.findHeadings(read.seq)
      : ((await controller.headings.ask()) ?? []);
    const rect = frame.getBoundingClientRect();
    const scale = frame.offsetWidth ? rect.width / frame.offsetWidth : 1;
    for (const heading of list) {
      // An element with an id that is no heading is an anchor, a scroll's point but no heading of the card.
      if (heading.level === 0 && !withAnchors) continue;
      const fraction =
        heading.top !== undefined ? fractionOf(scroller, frame, heading.top, scale) : undefined;
      found.push({
        source: "frame",
        frame,
        seq: read?.seq ?? 0,
        start: heading.start,
        end: heading.end,
        top: heading.top,
        text: heading.text,
        level: heading.level,
        ...(heading.id ? { anchor: heading.id } : {}),
        ...(fraction !== undefined ? { fraction } : {}),
      });
    }
  }
  return found;
}

/** The place with the heading in view, from the headings read. */
export function placeWith(
  scroller: HTMLElement | null,
  headings: readonly { text: string; fraction?: number }[],
): Place {
  const place = placeOf(scroller);
  const heading = headingInView(headings, place.top, place.bottom);
  return { ...place, ...(heading !== undefined ? { heading } : {}) };
}

/** The pixels `--space-6` leaves above a point, read from the page's own tokens. */
export function spaceAbove(): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--space-6").trim();
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return 24;
  if (raw.endsWith("rem"))
    return value * (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
  return value;
}

/** What a scroll found for its point: where to go and what to mark, or why there is no such point. */
export type Target = { to: number; mark?: () => () => void } | { missing: "heading" | "anchor" };

/** How far down the scroller a point of a frame's page is, `top` in the page's own pixels. */
function frameOffset(scroller: HTMLElement, frame: HTMLIFrameElement, top: number): number {
  const rect = frame.getBoundingClientRect();
  const scale = frame.offsetWidth ? rect.width / frame.offsetWidth : 1;
  return rect.top - scroller.getBoundingClientRect().top + scroller.scrollTop + top * scale;
}

/**
 * Where a point already gone to is now, for keeping it as the card reflows:
 * nothing is opened or marked. Null while nothing drawn is there, or while its
 * frame does not answer.
 */
export async function pointNow(reading: Reading, at: At): Promise<number | null> {
  const { entry, scroller } = reading;
  if (!scroller) return null;
  const size = () => ({ height: scroller.clientHeight, scrollHeight: scroller.scrollHeight });
  if ("fraction" in at || "edge" in at) return scrollTopFor(at, size(), 0);
  const headings = await headingsOf(reading, { withAnchors: "anchor" in at });
  const found =
    "heading" in at
      ? headingNamed(headings, at.heading)
      : headings.find((one) => one.anchor === at.anchor);
  if (found?.source === "frame") {
    if (found.top === undefined) return null;
    return scrollTopFor(
      { offset: frameOffset(scroller, found.frame, found.top) },
      size(),
      spaceAbove(),
    );
  }
  const element =
    found?.element ??
    ("anchor" in at ? entry.querySelector<HTMLElement>(`#${CSS.escape(at.anchor)}`) : null);
  if (!element?.checkVisibility()) return null;
  const offset =
    element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  return scrollTopFor({ offset }, size(), spaceAbove());
}

/** How long the reading area must keep its height to have settled, and how long that is waited for. */
const SETTLED_MS = 200;
const SETTLE_WAIT_MS = 1500;

/** Returns once the reading area keeps its height: a card that changed size draws its words again over several frames. */
export async function readingSettled(): Promise<void> {
  const sizeNow = () => {
    const scroller = readingOf()?.scroller;
    return scroller ? `${scroller.clientHeight}/${scroller.scrollHeight}` : "";
  };
  let size = sizeNow();
  let since = Date.now();
  for (const until = since + SETTLE_WAIT_MS; Date.now() < until; ) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    const now = sizeNow();
    if (now !== size) {
      size = now;
      since = Date.now();
    } else if (Date.now() - since >= SETTLED_MS) return;
  }
}

function openedAbove(element: Element): boolean {
  let opened = false;
  for (let at = element.parentElement; at; at = at.parentElement)
    if (at instanceof HTMLDetailsElement && !at.open) {
      at.open = true;
      opened = true;
    }
  return opened;
}

/** The next drawn frame, or a moment later where none is drawn: a hidden window or background tab draws none. */
export const nextFrame = () =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 100);
    requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve();
    });
  });
/** How long a point a scroll went to stays marked. */
export const MARK_MS = 1500;

/** Marks a window element with `--accent-dim` for a moment; returns how to take the mark off early. */
function markElement(element: HTMLElement): () => void {
  const before = element.style.backgroundColor;
  element.style.backgroundColor = "var(--accent-dim)";
  const timer = window.setTimeout(() => restore(), MARK_MS);
  function restore() {
    window.clearTimeout(timer);
    element.style.backgroundColor = before;
  }
  return restore;
}

type FrameHeadingFound = Extract<Heading, { source: "frame" }>;

/** Marks a frame's heading with the frame's own find highlight (`--accent-dim`) for a moment. */
function markFrame(heading: FrameHeadingFound): () => void {
  const timer = window.setTimeout(() => restore(), MARK_MS);
  function restore() {
    window.clearTimeout(timer);
    // Words the person looks for since then are lit in this mark's place, and a clear would take them instead.
    const find = useCardFind.getState();
    if (find.open && find.words.trim()) return;
    void controllerOf(heading.frame)?.findMark(0, [], -1);
  }
  return restore;
}

/**
 * How far down its page a frame's heading is, with the closed sections holding
 * it opened: by the mark of its words, or, where the read left the page's
 * finding to the person's open Find, by a second read that marks nothing.
 */
async function topInFrame(found: FrameHeadingFound): Promise<number | undefined> {
  // An id with no words has no span to mark: it is gone to by its top alone.
  if (found.start === found.end) return found.top;
  const controller = controllerOf(found.frame);
  if (found.seq > 0)
    return (await controller?.findMark(found.seq, [[found.start, found.end]], 0))?.top;
  const opened = await controller?.headings.ask(found.start);
  return opened?.find(
    (one) => one.start === found.start && one.level === found.level && one.text === found.text,
  )?.top;
}

/**
 * Where `at` goes in `reading`, with the closed sections above it opened; a
 * heading is found by its words and an anchor by its id.
 */
export async function targetOf(reading: Reading, at: At): Promise<Target> {
  const scroller = reading.scroller;
  const size = { height: scroller?.clientHeight ?? 0, scrollHeight: scroller?.scrollHeight ?? 0 };
  if ("fraction" in at) return { to: scrollTopFor({ fraction: at.fraction }, size, 0) };
  if ("edge" in at) return { to: scrollTopFor({ edge: at.edge }, size, 0) };
  const headings = await headingsOf(reading, { toMark: true, withAnchors: "anchor" in at });
  const found =
    "heading" in at
      ? headingNamed(headings, at.heading)
      : headings.find((one) => one.anchor === at.anchor);
  if (!found) {
    if ("anchor" in at && reading.entry.querySelector(`#${CSS.escape(at.anchor)}`)) {
      const element = reading.entry.querySelector<HTMLElement>(`#${CSS.escape(at.anchor)}`);
      if (element) return windowTarget(reading, element);
    }
    return { missing: "heading" in at ? "heading" : "anchor" };
  }
  if (found.source === "window") return windowTarget(reading, found.element);
  const top = await topInFrame(found);
  if (top === undefined || !scroller) return { missing: "heading" in at ? "heading" : "anchor" };
  // The opened section grows the frame a moment later; its heading's place in the page is already right.
  await nextFrame();
  const offset = frameOffset(scroller, found.frame, top);
  // A heading the read found undrawn sat in a closed section, open by now: the frame grows over the next frames, and a scroll before that is held short by the old height.
  if (found.top === undefined) {
    const reach = offset - spaceAbove() + scroller.clientHeight;
    let last = scroller.scrollHeight;
    for (const until = Date.now() + GROWTH_WAIT_MS; last < reach && Date.now() < until; ) {
      await new Promise((resolve) => setTimeout(resolve, 40));
      // A short section at a card's end never fills reach: the height having grown and held is the end of it.
      const now = scroller.scrollHeight;
      if (now === last && now > size.scrollHeight) break;
      last = now;
    }
  }
  return {
    to: scrollTopFor(
      { offset },
      { height: scroller.clientHeight, scrollHeight: scroller.scrollHeight },
      spaceAbove(),
    ),
    ...(found.seq > 0 && found.end > found.start ? { mark: () => markFrame(found) } : {}),
  };
}

async function windowTarget(reading: Reading, element: HTMLElement): Promise<Target> {
  if (openedAbove(element)) await nextFrame();
  const scroller = reading.scroller;
  if (!scroller) return { to: 0, mark: () => markElement(element) };
  const offset =
    element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  return {
    to: scrollTopFor(
      { offset },
      { height: scroller.clientHeight, scrollHeight: scroller.scrollHeight },
      spaceAbove(),
    ),
    mark: () => markElement(element),
  };
}

const STOPPERS = ["wheel", "keydown", "pointerdown", "touchstart"] as const;
const SETTLE_MS = 120;
/** How long a scroll waits for a section it opened to grow the page to the target. */
const GROWTH_WAIT_MS = 1200;
const SCROLL_CEILING_MS = 4000;

/**
 * Moves `scroller` to `top`, smoothly unless `instant` or Reduce Motion cuts,
 * and resolves once it stops. A wheel, key or press of the person's stops a
 * smooth scroll where it is.
 */
export async function scrollTo(
  scroller: HTMLElement,
  top: number,
  instant: boolean,
): Promise<{ stopped: boolean }> {
  if (instant || prefersReducedMotion() || typeof scroller.scrollTo !== "function") {
    scroller.scrollTop = top;
    await nextFrame();
    return { stopped: false };
  }
  let stopped = false;
  const stop = (event: Event) => {
    if (!event.isTrusted) return;
    stopped = true;
    // A scroll to where it is cancels the smooth one under way.
    scroller.scrollTo({ top: scroller.scrollTop, behavior: "auto" });
  };
  for (const name of STOPPERS)
    document.addEventListener(name, stop, { capture: true, passive: true });
  try {
    scroller.scrollTo({ top, behavior: "smooth" });
    let last = scroller.scrollTop;
    let since = Date.now();
    const began = since;
    while (!stopped && Date.now() - began < SCROLL_CEILING_MS) {
      await new Promise((resolve) => setTimeout(resolve, 40));
      if (Math.abs(scroller.scrollTop - top) <= 1) break;
      if (scroller.scrollTop !== last) {
        last = scroller.scrollTop;
        since = Date.now();
      } else if (Date.now() - since >= SETTLE_MS) break;
    }
  } finally {
    for (const name of STOPPERS) document.removeEventListener(name, stop, { capture: true });
  }
  return { stopped };
}
