import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { useCallStore } from "../../call/callController";
import { releaseReadingAnchor } from "../../cards/cardMaximize";
import { headHeight } from "../../cards/cardReadingPlace";
import type { StackEntry } from "../stack";
import { useShellStore } from "../store";
import { ZEN_REST_MS } from "../zenMode";
import "./fork_readingRoom.css";

/**
 * FORK-1560, the captain: a maximized card "sub-optimally uses the visual space. The card title and stuff don't need to
 * remain at the top once we scroll down", nor the line under it. Scrolling down takes the bars around the card away and
 * scrolling up brings them back, by the iPhone's rule (FORK-734).
 *
 * Nothing here writes `scrollTop`. As the bars leave, the body's top edge rises; the body takes that rise back above its words
 * in the same paint, so the line being read stays where it is.
 */

/** Whether a maximized `entry` gives its bars' room to its words: a live card, a past card or a task's record. */
export const givesBarsRoom = (entry: StackEntry | undefined): boolean =>
  entry !== undefined &&
  !entry.conversation &&
  !entry.panelCard &&
  !entry.browserTaskId &&
  !entry.crewmateTaskId;

/** How far the person scrolls one way before the bars go or come back. */
export const TRAVEL_PX = 24;
/** How long the pointer rests on the window's top edge before the bars return: Zen's own rest. */
export const TOP_EDGE_REST_MS = ZEN_REST_MS;
/** The top edge that counts, the air a card with its bars away keeps above it (fork_readingRoom.css). */
const TOP_EDGE_PX = 8;

export type Reading = {
  /** Which scroller read this. */
  scroller: unknown;
  top: number;
  /** The scroller's own height. */
  room: number;
  /** The furthest the content scrolls. */
  range: number;
  /** The place the reader is past once the rows above the words have scrolled off. */
  filler: number;
};

export type Room = { away: boolean; travel: number; last: Reading | null };

export const AT_REST: Room = { away: false, travel: 0, last: null };

const within = ({ top, range }: Reading) => Math.min(Math.max(top, 0), Math.max(range, 0));

/**
 * The scroller's newest reading, and whether the bars stand away after it. Taking the bars away changes the scroller's
 * height and range, as a frame that draws late does, so a reading that differs in either only starts the count again;
 * otherwise the bars would flicker as the room they leave changes.
 */
export function readRoom(room: Room, reading: Reading): Room {
  const { last } = room;
  if (room.away && within(reading) < reading.filler)
    return { away: false, travel: 0, last: reading };
  if (
    !last ||
    last.scroller !== reading.scroller ||
    last.room !== reading.room ||
    last.range !== reading.range
  )
    return { away: room.away, travel: 0, last: reading };
  const moved = within(reading) - within(last);
  if (moved === 0) return { ...room, last: reading };
  const travel = room.travel === 0 || moved > 0 === room.travel > 0 ? room.travel + moved : moved;
  const away =
    travel >= TRAVEL_PX && within(reading) >= reading.filler
      ? true
      : travel <= -TRAVEL_PX
        ? false
        : room.away;
  return { away, travel, last: reading };
}

const AWAY = "data-card-bars-away";
const FILLED = "data-card-bars-filler";
/** The parts the bars take with them (fork_readingRoom.css). Text being written in one keeps them in sight. */
const CARD_ROWS = "[data-card-head],[data-card-bars],[data-card-facts],[data-card-comment-row]";
const WINDOW_BARS = "[data-topbar],[data-window-controls],[data-card-pager-lane]";
/** Under Zen the window's edges are Zen's own, so only the card's own rows leave. */
const zen = () => root().hasAttribute("data-zen");
const hiddenParts = () => (zen() ? CARD_ROWS : `${WINDOW_BARS},${CARD_ROWS}`);

type Controller = {
  shown: () => HTMLElement | null;
  /** Lays the card stack out again at once (`useCardPresentation`). */
  settle: () => void;
  /** Something needs the bars in sight, so nothing takes them. */
  held: () => boolean;
  room: Room;
  /** The page height two columns are cut at while the bars are away: the one worked out before they left. */
  page: number | null;
  /** The body carrying the filler, and how much taller the bars' leaving made it. */
  filled: { body: HTMLElement; rise: number; gain: number } | null;
};

/** The one card layer's, while its shown entry is maximized and the setting is on. */
let current: Controller | null = null;

const root = () => document.documentElement;
const bodyOf = (entry: HTMLElement | null) =>
  entry?.querySelector<HTMLElement>("[data-card-body]") ?? null;
const surfaceOf = (entry: HTMLElement) =>
  entry.querySelector<HTMLElement>("[data-card-surface], [data-response-card]");

const tokenMs = (name: string) =>
  Number.parseFloat(getComputedStyle(root()).getPropertyValue(name)) || 0;

function fadeIn(elements: Iterable<Element>): void {
  const duration = tokenMs("--dur-fast");
  if (duration <= 0) return;
  for (const element of elements) element.animate([{ opacity: 0 }, { opacity: 1 }], { duration });
}

/** The buttons went out hidden with the bars, so the return asks them back whatever Zen is by then. */
let buttonsHidden = false;

function moveWindowButtons(to: "hide-buttons" | "show-buttons"): void {
  if (to === "hide-buttons") {
    if (zen()) return;
    buttonsHidden = true;
  } else {
    if (zen() && !buttonsHidden) return;
    buttonsHidden = false;
  }
  void window.infinitary.app.controlWindow(to).catch(() => {});
}

export const barsAway = () => root().hasAttribute(AWAY);

/** A part out of sight only because the bars took it: a command still acts on it, bringing them back first. */
export const hiddenByBars = (part: Element) => barsAway() && part.closest(hiddenParts()) !== null;

/** How much of the body a spacer takes besides its words while the bars are away; none with them in sight. */
export const spacerPx = (body: HTMLElement, spacer: "filler" | "foot") =>
  Number.parseFloat(body.style.getPropertyValue(`--bars-${spacer}`)) || 0;

/**
 * The height a reading key pages by. A page up brings the bars back over the body's foot, so its step is the body's
 * height with them in sight, and no line is skipped.
 */
export function pagedHeight(body: HTMLElement, key: string, shift: boolean): number {
  const up = key === "PageUp" || (key === " " && shift);
  const gain = up && barsAway() ? (current?.filled?.gain ?? 0) : 0;
  return body.clientHeight - gain;
}

/** The card's own rows the bars take, outermost only, which leave under Zen as well. */
const rowsHeight = (entry: HTMLElement) =>
  [...entry.querySelectorAll<HTMLElement>(CARD_ROWS)]
    .filter((row, _, all) => !all.some((other) => other !== row && other.contains(row)))
    .reduce((sum, row) => sum + (row.offsetHeight || 0), 0);

/** How tall the body is once the bars are away, worked out from the card as it stands now. */
function awayHeight(entry: HTMLElement, body: HTMLElement): number {
  const surface = surfaceOf(entry);
  const rows = rowsHeight(entry);
  if (zen() || !surface) return body.clientHeight + rows;
  return (
    body.clientHeight +
    Math.max(0, window.innerHeight - 2 * TOP_EDGE_PX - surface.offsetHeight) +
    rows
  );
}

/**
 * The height two columns are cut at: the body's with the bars away, steady as they come and go, so the cuts stay
 * where they are and no line moves (the plan: "the columns are not cut again in the middle of a scroll").
 */
export function pageHeight(body: HTMLElement): number {
  const entry = current?.shown();
  if (!current || !entry || bodyOf(entry) !== body) return body.clientHeight;
  return barsAway() && current.page ? current.page : awayHeight(entry, body);
}

function takeAway(controller: Controller): boolean {
  const entry = controller.shown();
  const body = bodyOf(entry);
  if (!entry || !body || barsAway() || controller.held()) return false;
  controller.page = awayHeight(entry, body);
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused.closest(hiddenParts())) {
    if (focused.matches("input, textarea, [contenteditable]")) return false;
    // Maximizing leaves focus on the size button in the top row; reading on from there hands it to the card.
    entry.focus({ preventScroll: true });
  }
  // A scroll inside the card's page is one the held place from Maximize never hears (cardMaximize.ts), and it would
  // take the body back there as the card grows.
  releaseReadingAnchor();
  const surface = surfaceOf(entry);
  const from = surface?.getBoundingClientRect();
  const top = body.getBoundingClientRect().top;
  const height = body.clientHeight;
  const head = headHeight(body);
  const at = body.scrollTop;
  // A window's height of spare room under the words while the card grows: the range never falls under the reader's
  // place, so the browser never moves it.
  const spare = window.innerHeight;
  body.style.setProperty("--bars-filler", "0px");
  body.style.setProperty("--bars-foot", `${spare}px`);
  body.style.overflowAnchor = "none";
  body.setAttribute(FILLED, "");
  root().setAttribute(AWAY, "");
  controller.settle();
  const rise = Math.max(0, top - body.getBoundingClientRect().top);
  body.style.setProperty("--bars-filler", `${rise}px`);
  body.style.setProperty("--bars-head", `${head - headHeight(body)}px`);
  const rangeWithoutSpare = body.scrollHeight - body.clientHeight - spare;
  body.style.setProperty("--bars-foot", `${Math.max(0, Math.ceil(at - rangeWithoutSpare))}px`);
  controller.filled = { body, rise, gain: body.clientHeight - height };
  const to = surface?.getBoundingClientRect();
  const duration = tokenMs("--dur-fast");
  if (surface && from && to && duration > 0) {
    const round = getComputedStyle(surface).borderRadius;
    surface.animate(
      [
        {
          clipPath: `inset(${from.top - to.top}px 0px ${to.bottom - from.bottom}px 0px round ${round})`,
        },
        { clipPath: `inset(0px 0px 0px 0px round ${round})` },
      ],
      { duration, easing: "ease-out" },
    );
  }
  moveWindowButtons("hide-buttons");
  return true;
}

function putBack(controller: Controller | null): void {
  if (!barsAway()) return;
  const filled = controller?.filled;
  if (controller) controller.page = null;
  root().removeAttribute(AWAY);
  controller?.settle();
  if (filled) {
    filled.body.removeAttribute(FILLED);
    filled.body.style.removeProperty("--bars-filler");
    filled.body.style.removeProperty("--bars-foot");
    filled.body.style.removeProperty("--bars-head");
    // Scroll anchoring reads the spacer's going as the words moving and would write `scrollTop` itself, so it stays off
    // until the layout without the spacer has been made.
    void filled.body.scrollHeight;
    requestAnimationFrame(() => {
      if (!barsAway()) filled.body.style.removeProperty("overflow-anchor");
    });
    controller.filled = null;
  }
  const entry = controller?.shown();
  fadeIn([
    ...(zen() ? [] : document.querySelectorAll("[data-topbar], [data-card-pager-lane]")),
    ...(entry?.querySelectorAll("[data-card-head], [data-card-bars], [data-card-facts]") ?? []),
  ]);
  moveWindowButtons("show-buttons");
}

/** Every bar back, and the count started again: before a command that needs a hidden part, or for a new card. */
export function bringBarsBack(): void {
  putBack(current);
  if (current) current.room = AT_REST;
}

/** The command that shows or hides the bars (`cards.bars`). */
export function toggleBars(): void {
  if (!current) return;
  if (barsAway()) bringBarsBack();
  else if (takeAway(current)) current.room = { ...AT_REST, away: true };
}

/**
 * A write to the body's `scrollTop` that the person did not make (the frame keeping the reading place in two columns):
 * the count starts from where it put the body, so a restored place is never read as the person scrolling down.
 */
export function placeWritten(body: HTMLElement): void {
  if (current && bodyOf(current.shown()) === body)
    current.room = { ...current.room, travel: 0, last: readingOf(current, body) };
}

/** Whether `cards.bars` has a card to act on. */
export const barsCanMove = () => current !== null;

function readingOf(controller: Controller, body: HTMLElement): Reading {
  const margin = Number.parseFloat(getComputedStyle(body).marginTop) || 0;
  return {
    scroller: body,
    top: body.scrollTop,
    room: body.clientHeight,
    range: body.scrollHeight - body.clientHeight,
    // With the bars away the filler is the padding in place; with them in sight, the rise they would give: from the
    // body's top edge to where it would stand under the window's top air and the card's hairline.
    filler:
      barsAway() && controller.filled
        ? controller.filled.rise
        : zen()
          ? rowsHeight(controller.shown() as HTMLElement)
          : Math.max(0, body.getBoundingClientRect().top - TOP_EDGE_PX - 1 - margin),
  };
}

export function useReadingRoom(
  shell: RefObject<HTMLElement | null>,
  {
    on,
    card,
    ready,
    hold,
    settle,
  }: {
    /** The shown entry is maximized, is one that scrolls, and the setting is on. */
    on: boolean;
    /** What is shown; another one starts with every bar. */
    card: string | null;
    /** The shown entry has drawn. */
    ready: boolean;
    /** Something needs the bars: Find is open, an error is shown, or a call's chip holds its Mute and End there. */
    hold: boolean;
    settle: () => void;
  },
): void {
  const latest = useRef({ hold, settle });
  latest.current = { hold, settle };

  // biome-ignore lint/correctness/useExhaustiveDependencies: another card starts with every bar
  useLayoutEffect(() => {
    if (!on) return;
    const controller: Controller = {
      shown: () =>
        shell.current?.querySelector<HTMLElement>(':scope > [data-stage-entry="shown"]') ?? null,
      settle: () => latest.current.settle(),
      held: () => latest.current.hold,
      room: AT_REST,
      page: null,
      filled: null,
    };
    current = controller;
    return () => {
      putBack(controller);
      if (current === controller) current = null;
    };
  }, [on, card, shell]);

  useLayoutEffect(() => {
    if (hold) bringBarsBack();
  }, [hold]);

  // The page two columns are cut at and the window buttons are those of the window and mode the bars left in, so a
  // window of another size, or Zen turned on or off, brings them back and the next scroll takes them again.
  useEffect(() => {
    if (!on) return;
    const settleBack = () => bringBarsBack();
    window.addEventListener("resize", settleBack);
    const mode = new MutationObserver(settleBack);
    mode.observe(root(), { attributes: true, attributeFilter: ["data-zen"] });
    return () => {
      window.removeEventListener("resize", settleBack);
      mode.disconnect();
    };
  }, [on]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: another card arms the count again
  useEffect(() => {
    if (!on || !ready) return;
    let armed = false;
    // Counting starts once the card has drawn and come to rest, so restoring a reading place hides nothing.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const body = current && bodyOf(current.shown());
        if (current && body) current.room = { ...current.room, last: readingOf(current, body) };
        armed = true;
      });
    });
    const scrolled = (event: Event) => {
      const controller = current;
      if (!armed || !controller || controller.held()) return;
      const body = bodyOf(controller.shown());
      if (!body || event.target !== body) return;
      const next = readRoom(controller.room, readingOf(controller, body));
      controller.room = next;
      if (next.away && !barsAway()) {
        if (!takeAway(controller)) controller.room = { ...next, away: false };
      } else if (!next.away && barsAway()) putBack(controller);
    };
    let rest: number | undefined;
    const pointed = (event: PointerEvent) => {
      if (!barsAway() || event.clientY > TOP_EDGE_PX) {
        window.clearTimeout(rest);
        rest = undefined;
      } else rest ??= window.setTimeout(bringBarsBack, TOP_EDGE_REST_MS);
    };
    document.addEventListener("scroll", scrolled, true);
    window.addEventListener("pointermove", pointed, true);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(rest);
      document.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("pointermove", pointed, true);
    };
  }, [on, card, ready]);
}

/**
 * `useReadingRoom` for the stage's shown card (stage/CardLayer.tsx): on while the card is maximized, cards room is on
 * and it is a card whose body scrolls. `drawn` is the shown entry's drawing at rest, `finding` Find being open.
 */
export function useMaximizedReadingRoom(
  shell: RefObject<HTMLElement | null>,
  card: StackEntry | undefined,
  maximized: boolean,
  drawn: boolean,
  finding: boolean,
  settle: () => void,
): void {
  const cardsRoom = useShellStore((s) => s.cardsRoom);
  const cardId = card?.id;
  const actionError = useShellStore((s) => (cardId ? s.cardActionErrors[cardId] : undefined));
  // The top bar holds an open microphone's Mute and End while a card is maximized (docs/live-voice.md).
  const onCall = useCallStore((s) => s.state === "connecting" || s.state === "live");
  const reading = `${cardId}:${card?.recordView ?? ""}`;
  // Drawn once is enough: a task record maximized after it opened never reports a drawing at its new width.
  const drawnReading = useRef<string | null>(null);
  if (drawn) drawnReading.current = reading;
  useReadingRoom(shell, {
    on: cardsRoom && maximized && givesBarsRoom(card),
    card: reading,
    ready: drawnReading.current === reading,
    hold: finding || actionError !== undefined || onCall,
    settle,
  });
}
