import * as m from "@shared/i18n/messages.generated";
import { FRAME_MAP_KINDS } from "@shared/plugins/fork_frameMapSketch";
import type React from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useShellStore } from "../app/store";
import type { CardMiniMapProps } from "../design/cards/fork_cardMiniMapSlot";
import { focusWithRing } from "../design/focus";
import { controllerOf } from "../plugins/frames/frameFocus";
import { fitName } from "./fork_cardMiniMapNames";
import { type BodySketch, pageTopIn, readBodySketch } from "./fork_cardMiniMapRead";
import { MAP_EDGE, MAP_ROOM, MAP_WIDTH, mapViewBox, pressedArea } from "./fork_cardMiniMapRoom";
import { COLUMNS_MARK, columnsIn } from "./fork_magazineReadingAnchor";
import "./fork_cardMiniMap.css";

/**
 * The card mini-map (docs/renderer.md, "The card mini-map"): a small drawing
 * of a wide card's whole body, pinned at the body's end (its right, left to
 * right) as VS Code pins its mini-map beside the editor. A box over it marks the part of the body in
 * view; a press brings that part into view and a drag scrolls along; the
 * body's headings stand on it as names that scroll to their section. It
 * shows while Settings, Appearance, Card mini-map is on, on a body at least
 * MAP_MIN_BODY_WIDTH wide that scrolls itself. It stands in a column of its
 * own beside the body's words, except on a maximized card in two columns,
 * whose words keep the whole width: there it lies over them, see-through.
 */

/**
 * A regular card's body (560 px) stays whole; the conversation's (720 px, inside its
 * borders 718), a wide card's (800 px) and a full one's take the map.
 */
export const MAP_MIN_BODY_WIDTH = 700;
/** The tallest drawing, in the window's pixels; a longer body is drawn shorter, as well as narrower. */
const MAP_TALLEST = 8_192;
/** The least room between two names' tops, one name's height and a pixel. */
const NAME_STEP = 18;
/** Where a pressed name puts its heading, under the body's top edge. */
const NAME_LANDING = 8;
/** The least time between two reads of the body, however often it changes. */
const READ_GAP_MS = 400;
/** The share of its height a body changes by before it is read without that wait: its map no longer shows its shape. */
const REREAD_SHARE = 0.1;

const KIND = {
  text: FRAME_MAP_KINDS.indexOf("text"),
  fill: FRAME_MAP_KINDS.indexOf("fill"),
  edge: FRAME_MAP_KINDS.indexOf("edge"),
  media: FRAME_MAP_KINDS.indexOf("media"),
};

/**
 * From the map to the end of `scroller`'s view. Where scroll bars take room, their strip
 * (`--bar-room`, design/tokens/scrollbars.css) is that much of MAP_EDGE already, as it is of the
 * body's own padding, so the map stands where it does with bars that take none.
 */
export function mapEdge(scroller: Element): number {
  const strip = Number.parseFloat(getComputedStyle(scroller).getPropertyValue("--bar-room")) || 0;
  return Math.max(0, MAP_EDGE - strip);
}

/** The map's drawing scale: the body's content width to the map's, held under MAP_TALLEST. */
function scaleOf(sketch: BodySketch): number {
  return Math.min(MAP_WIDTH / Math.max(1, sketch.width), MAP_TALLEST / Math.max(1, sketch.height));
}

export function CardMiniMap({ body, drawn, onRoom }: CardMiniMapProps) {
  const on = useShellStore((s) => s.cardMiniMap);
  const [shown, setShown] = useState(false);
  const [over, setOver] = useState(false);
  useLayoutEffect(() => {
    if (!on) {
      setShown(false);
      return;
    }
    let over = columnsIn(body) === 2;
    setOver(over);
    const marks = new MutationObserver(() => {
      if ((columnsIn(body) === 2) === over) return;
      over = !over;
      // Before the frame lays out again: its page keeps the part being read through the change that turns two
      // columns on, for 1.5 seconds (fork_frameMagazineScript.ts), and loses it to a second change of width after that.
      flushSync(() => setOver(over));
    });
    marks.observe(body, { childList: true, subtree: true, attributeFilter: [COLUMNS_MARK] });
    // The body's own width, never its padding, decides, so the room the map takes never undoes it.
    const decide = () =>
      setShown(
        body.offsetWidth >= MAP_MIN_BODY_WIDTH &&
          /^(auto|scroll)$/.test(getComputedStyle(body).overflowY),
      );
    decide();
    const observer = new ResizeObserver(decide);
    observer.observe(body);
    return () => {
      observer.disconnect();
      marks.disconnect();
    };
  }, [body, on]);
  useLayoutEffect(() => onRoom(shown && !over ? MAP_ROOM : 0), [shown, over, onRoom]);
  useLayoutEffect(() => () => onRoom(0), [onRoom]);
  if (!shown || !drawn) return null;
  return <MiniMapDrawing body={body} over={over} />;
}

/**
 * Reads the body again a moment after anything in it changes: its own rows, a frame's page, its size or
 * the window's colors. A read on a long card's frame takes several milliseconds, so it waits for the
 * window's idle time and is skipped while the window or the card is hidden, which shows no map. Until a
 * read has found the body drawn, each change is read at once, so the map shows with the body's first words,
 * and so is a body that grew or shrank by more than REREAD_SHARE, as when older rounds come in above.
 */
function useBodySketch(body: HTMLDivElement): BodySketch | null {
  const [sketch, setSketch] = useState<BodySketch | null>(null);
  useEffect(() => {
    let alive = true;
    let timer = 0;
    let idle = 0;
    let waiting = false;
    let skipped = false;
    let busy = false;
    let again = false;
    let last = 0;
    let drawn = false;
    let height = 0;
    const followed = new Map<HTMLIFrameElement, () => void>();
    const sizes = new ResizeObserver(() => {
      if (Math.abs(body.scrollHeight - height) > height * REREAD_SHARE) void run();
      else schedule();
    });
    const follow = () => {
      const frames = new Set(body.querySelectorAll("iframe"));
      for (const [frame, release] of followed)
        if (!frames.has(frame)) {
          release();
          followed.delete(frame);
        }
      for (const frame of frames) {
        sizes.observe(frame);
        if (followed.has(frame)) continue;
        const controller = controllerOf(frame);
        if (controller) followed.set(frame, controller.map.follow(schedule));
      }
      for (const child of body.children) sizes.observe(child);
    };
    const run = async () => {
      if (busy) {
        again = true;
        return;
      }
      // The window showing again reads on visibilitychange; a card shown again, on its new size.
      if (document.hidden || !body.checkVisibility()) {
        skipped = true;
        return;
      }
      skipped = false;
      busy = true;
      last = performance.now();
      follow();
      const next = await readBodySketch(body);
      busy = false;
      if (!alive) return;
      drawn = next.answered && next.shapes.length > 0;
      height = next.height;
      setSketch(next);
      if (again) {
        again = false;
        schedule();
      }
    };
    function schedule() {
      if (!drawn) {
        void run();
        return;
      }
      // One wait at a time: a body that changes without rest, as a reply streams in, is read on its way.
      if (waiting) return;
      waiting = true;
      timer = window.setTimeout(
        () => {
          idle = window.requestIdleCallback(
            () => {
              waiting = false;
              void run();
            },
            { timeout: READ_GAP_MS },
          );
        },
        Math.max(50, READ_GAP_MS - (performance.now() - last)),
      );
    }
    const shows = () => {
      if (skipped && !document.hidden) schedule();
    };
    document.addEventListener("visibilitychange", shows);
    sizes.observe(body);
    const changes = new MutationObserver(schedule);
    changes.observe(body, { childList: true, subtree: true, characterData: true });
    const looks = useShellStore.subscribe((state, previous) => {
      if (state.theme !== previous.theme || state.colorTheme !== previous.colorTheme) schedule();
    });
    void run();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.cancelIdleCallback(idle);
      document.removeEventListener("visibilitychange", shows);
      sizes.disconnect();
      changes.disconnect();
      looks();
      for (const release of followed.values()) release();
    };
  }, [body]);
  return sketch;
}

/** Draws the sketch at scale `k`: boxes and pictures first, then borders, then the lines of words over them. */
function drawSketch(canvas: HTMLCanvasElement, sketch: BodySketch, k: number): void {
  const ratio = window.devicePixelRatio || 1;
  const height = Math.max(1, Math.ceil(sketch.height * k));
  canvas.width = Math.round(MAP_WIDTH * ratio);
  canvas.height = Math.round(height * ratio);
  canvas.style.height = `${height}px`;
  const paint = canvas.getContext("2d");
  if (!paint) return;
  paint.setTransform(ratio, 0, 0, ratio, 0, 0);
  paint.clearRect(0, 0, MAP_WIDTH, height);
  const hair = 1 / ratio;
  const pass = (
    kind: number,
    alpha: number,
    draw: (x: number, y: number, w: number, h: number) => void,
  ) => {
    paint.globalAlpha = alpha;
    for (const [x, y, w, h, shapeKind, color] of sketch.shapes) {
      if (shapeKind !== kind) continue;
      const hex = sketch.colors[color];
      if (!hex) continue;
      paint.fillStyle = hex;
      paint.strokeStyle = hex;
      draw(x * k, y * k, w * k, h * k);
    }
  };
  pass(KIND.fill, 1, (x, y, w, h) => paint.fillRect(x, y, w, h));
  pass(KIND.media, 0.3, (x, y, w, h) => paint.fillRect(x, y, w, h));
  paint.lineWidth = hair;
  pass(KIND.edge, 0.9, (x, y, w, h) =>
    paint.strokeRect(x + hair / 2, y + hair / 2, Math.max(0, w - hair), Math.max(0, h - hair)),
  );
  // A line of words is a bar through its middle, as VS Code draws a line it shows no letters of.
  pass(KIND.text, 0.8, (x, y, w, h) =>
    paint.fillRect(x, y + h * 0.22, Math.max(hair, w), Math.max(hair, h * 0.56)),
  );
  paint.globalAlpha = 1;
}

type PlacedName = { top: number; level: number; name: string; at: number };

/**
 * The names the map has room for, each at its heading's place or just under
 * the name above: the smallest levels give way first, so a long card keeps
 * its main headings. A name stands while its top is on the drawing, so the
 * last section's name, whose heading sits at the body's foot, hangs below
 * the drawing rather than going (the map's height takes it in, `tall`).
 */
function placeNames(names: BodySketch["names"], k: number, room: number): PlacedName[] {
  for (let deepest = 5; deepest >= 1; deepest--) {
    let last = Number.NEGATIVE_INFINITY;
    const placed = names
      .filter((name) => name.level <= deepest)
      .map((name) => {
        last = Math.max(last + NAME_STEP, name.top * k);
        return { ...name, at: last };
      });
    const fits = placed.every((name) => name.at < room);
    if (fits || deepest === 1) return placed.filter((name) => name.at < room);
  }
  return [];
}

/** A card's chrome in its top corner, a merge card's risk chart, which hangs over the body's top end. */
function cardAside(body: HTMLElement): HTMLElement | null {
  return (
    body.closest("[data-response-card]")?.querySelector<HTMLElement>("[data-card-aside]") ?? null
  );
}

/**
 * How far, in the window's pixels, the map starts below `top` so it stands
 * MAP_EDGE under the card's aside where the aside reaches over the map's
 * column: the aside is drawn above the body, so a map under it would be
 * hidden and its names could not be pressed.
 */
function asideDrop(body: HTMLElement, top: number, left: number, right: number): number {
  const box = cardAside(body)?.getBoundingClientRect();
  if (!box || box.height === 0 || box.left >= right || box.right <= left) return 0;
  return Math.max(0, box.bottom + MAP_EDGE - top);
}

function MiniMapDrawing({ body, over }: { body: HTMLDivElement; over: boolean }) {
  const sketch = useBodySketch(body);
  const anchorRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const slideRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const namesRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ top: number; y: number } | null>(null);
  const k = sketch ? scaleOf(sketch) : 0;
  const drawnHeight = sketch ? Math.max(1, Math.ceil(sketch.height * k)) : 0;
  const names = useMemo(
    () => (sketch ? placeNames(sketch.names, k, Math.max(drawnHeight, NAME_STEP * 3)) : []),
    [sketch, k, drawnHeight],
  );
  const lastName = names.length ? (names[names.length - 1]?.at ?? 0) + NAME_STEP : 0;
  const tall = Math.max(drawnHeight, lastName);
  const [current, setCurrent] = useState(0);

  const metrics = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return null;
    const bodyRect = body.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    const scale = body.offsetWidth > 0 ? bodyRect.width / body.offsetWidth || 1 : 1;
    const view = body.clientHeight;
    const far = Math.max(0, body.scrollHeight - view);
    // The body's end is its left right to left, where its scrollbar's room is inside clientLeft.
    const style = getComputedStyle(body);
    const rtl = style.direction === "rtl";
    const padLeft = Number.parseFloat(style.paddingLeft) || 0;
    const edge = mapEdge(body);
    const left =
      (bodyRect.left - anchorRect.left) / scale +
      body.clientLeft +
      (rtl ? edge : body.clientWidth - edge - MAP_WIDTH);
    const top = (bodyRect.top - anchorRect.top) / scale + body.clientTop;
    const mapLeft = anchorRect.left + left * scale;
    const drop =
      asideDrop(body, anchorRect.top + top * scale, mapLeft, mapLeft + MAP_WIDTH * scale) / scale;
    const height = Math.max(0, Math.min(view - drop, tall));
    return {
      scale,
      left,
      top: top + drop,
      /** The map's own place in the body's content: how far its left edge is in, and its top under the view's. */
      content: (mapLeft - bodyRect.left) / scale - body.clientLeft - padLeft,
      drop,
      view,
      height,
      far,
      // How far the drawing slides up so the box stays on the map: all of it at the body's end.
      slide: far > 0 && tall > height ? (body.scrollTop / far) * (tall - height) : 0,
    };
  }, [body, tall]);

  const place = useCallback(() => {
    const map = mapRef.current;
    const view = viewRef.current;
    const at = metrics();
    if (!map || !view || !at) return;
    map.style.left = `${at.left}px`;
    map.style.top = `${at.top}px`;
    map.style.height = `${at.height}px`;
    // The map is a scroller this code alone moves (fork_cardMiniMap.css), so its drawing slides by its scroll place.
    map.scrollTop = at.slide;
    const shown = mapViewBox(body.scrollTop, at.view, k, tall);
    view.style.top = `${shown.top}px`;
    view.style.height = `${shown.height}px`;
    const press = pressRef.current;
    if (press && sketch) {
      press.style.top = `${at.slide}px`;
      press.style.height = `${at.height}px`;
      press.style.clipPath = pressedArea(at.height, sketch.controls, {
        left: at.content,
        top: body.scrollTop + at.drop - (pageTopIn(body) - sketch.pageTop),
      });
    }
    // The name of the section in view is the one Tab lands on, unless the keys are already among the names.
    if (!namesRef.current?.contains(document.activeElement)) {
      let inView = 0;
      names.forEach((name, index) => {
        if (name.top <= body.scrollTop + NAME_LANDING + 1) inView = index;
      });
      setCurrent(inView);
    }
  }, [body, k, metrics, names, sketch, tall]);

  useLayoutEffect(() => {
    if (sketch && canvasRef.current) drawSketch(canvasRef.current, sketch, k);
  }, [sketch, k]);

  useLayoutEffect(() => {
    place();
    const middle = body.parentElement;
    const section = body.closest("[data-response-card]");
    const sizes = new ResizeObserver(place);
    sizes.observe(body);
    if (section) sizes.observe(section);
    const aside = cardAside(body);
    if (aside) sizes.observe(aside);
    body.addEventListener("scroll", place, { passive: true });
    middle?.addEventListener("scroll", place, { passive: true });
    section?.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      sizes.disconnect();
      body.removeEventListener("scroll", place);
      middle?.removeEventListener("scroll", place);
      section?.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [body, place]);

  // The wheel over the map scrolls the body, which is not the map's own scroller; a passive listener could not keep the page still.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? body.clientHeight
            : 1;
      body.scrollTop += event.deltaY * unit;
    };
    map.addEventListener("wheel", wheel, { passive: false });
    return () => map.removeEventListener("wheel", wheel);
  }, [body]);

  const scrollTo = (top: number) => {
    body.scrollTo({
      top: Math.max(0, Math.min(top, body.scrollHeight - body.clientHeight)),
      behavior: "instant",
    });
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const slide = slideRef.current;
    const at = metrics();
    if (event.button !== 0 || !slide || !at || !k || (event.target as Element).closest("button"))
      return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    // A press brings the part under it to the middle of the body; the drag goes on from there.
    const y = (event.clientY - slide.getBoundingClientRect().top) / at.scale / k;
    scrollTo(y - at.view / 2);
    drag.current = { top: body.scrollTop, y: event.clientY };
    event.currentTarget.toggleAttribute("data-dragging", true);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    const at = metrics();
    if (!start || !at || at.far <= 0) return;
    // The box moves this far on the map for each pixel the body scrolls, so it stays under the
    // pointer: k on the drawing, less what the drawing slides up when the map is shorter than it.
    const travel = k - Math.max(0, tall - at.height) / at.far;
    if (travel > 0) scrollTo(start.top + (event.clientY - start.y) / at.scale / travel);
  };
  const onPointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    event.currentTarget.toggleAttribute("data-dragging", false);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(namesRef.current?.querySelectorAll("button") ?? []);
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const to =
      event.key === "ArrowDown" || event.key === "ArrowRight"
        ? Math.min(buttons.length - 1, at + 1)
        : event.key === "ArrowUp" || event.key === "ArrowLeft"
          ? Math.max(0, at - 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? buttons.length - 1
              : -1;
    if (to < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const button = buttons[to];
    if (!button) return;
    setCurrent(to);
    focusWithRing(button);
  };

  // Each name as drawn, cut to the room its button has (`fitName`); the whole name stays the button's own.
  const [fitted, setFitted] = useState<readonly string[]>([]);
  const [fontsIn, setFontsIn] = useState(false);
  useEffect(() => {
    let alive = true;
    void document.fonts.ready.then(() => {
      if (alive) setFontsIn(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a font that arrives late changes every width, so the names are fitted again
  useLayoutEffect(() => {
    const row = namesRef.current;
    const first = row?.querySelector("button");
    const paint = document.createElement("canvas").getContext("2d");
    if (!row || !first || !paint) {
      setFitted([]);
      return;
    }
    const style = getComputedStyle(first);
    paint.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    paint.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
    const px = (value: string) => Number.parseFloat(value) || 0;
    // The button's own gaps at both ends (fork_cardMiniMap.css), and a pixel of air: the canvas
    // and the page round a run's width apart.
    const room =
      row.clientWidth -
      2 * px(style.insetInlineEnd) -
      px(style.paddingLeft) -
      px(style.paddingRight) -
      px(style.borderLeftWidth) -
      px(style.borderRightWidth) -
      1;
    setFitted(
      names.map(({ name }) => fitName(name, room, (text) => paint.measureText(text).width)),
    );
  }, [names, fontsIn]);

  const inView = Math.min(current, Math.max(0, names.length - 1));
  return (
    <div data-card-mini-map-anchor="" ref={anchorRef}>
      <div
        data-card-mini-map=""
        data-over={over ? "" : undefined}
        ref={mapRef}
        style={{ width: MAP_WIDTH }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
      >
        <div data-card-mini-map-slide="" ref={slideRef} style={{ height: tall }}>
          <canvas ref={canvasRef} />
          <div data-card-mini-map-view="" ref={viewRef} />
          {over && <div data-card-mini-map-press="" ref={pressRef} />}
          {/* The names are one Tab stop, and the arrows move among them (docs/keyboard.md, "A new feature"). */}
          <div
            data-card-mini-map-names=""
            ref={namesRef}
            role="toolbar"
            aria-orientation="vertical"
            aria-label={m.cardMiniMapSections()}
            onKeyDown={onKeyDown}
            // place() leaves the stop alone while the keys are among the names, so it runs again once they leave, with a scroll or none.
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) place();
            }}
          >
            {names.map((name, index) => (
              <button
                // biome-ignore lint/suspicious/noArrayIndexKey: two sections may share a name and a place; their order is the key
                key={index}
                type="button"
                tabIndex={index === inView ? 0 : -1}
                aria-current={index === inView ? "location" : undefined}
                aria-label={name.name}
                title={
                  fitted[index] !== undefined && fitted[index] !== name.name ? name.name : undefined
                }
                style={{ top: name.at }}
                onClick={() => {
                  setCurrent(index);
                  scrollTo(name.top - NAME_LANDING);
                }}
              >
                {fitted[index] ?? name.name}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
