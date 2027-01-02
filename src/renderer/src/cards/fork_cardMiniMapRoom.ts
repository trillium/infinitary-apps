import { CARD_SIZES, type SizedCard } from "./cardGeometry";

/**
 * The room the card mini-map takes, and the room a card at the Wide size
 * grows by for it (docs/renderer.md, "The card mini-map"). It stands apart
 * from the map's drawing (fork_CardMiniMap.tsx) so the stage's width
 * arithmetic reads it without the DOM.
 */
export const MAP_WIDTH = 112;
/** From the map to the body's end edge, and from the body's words to the map. */
export const MAP_EDGE = 12;
export const MAP_GAP = 16;
/** The room the map takes past the body's usual 20 px of padding at its end. */
export const MAP_ROOM = MAP_GAP + MAP_WIDTH + MAP_EDGE - 20;

/**
 * `card` asking for the map's room as well: an undragged card at the Wide
 * size, 800 px, asks for 920 while `room` is set, so its body keeps the width
 * a Wide card's figures are drawn for (a full-width drawing is 750 units, one
 * a pixel). A dragged width is the captain's own, a regular card draws no
 * map, and a Full card's body keeps that width beside its map already.
 */
export function withMapRoom(card: SizedCard, room: number | undefined): SizedCard {
  return room && card.dragged === undefined && (card.width ?? "wide") === "wide"
    ? { ...card, mapRoom: room }
    : card;
}

/**
 * What the view keeps of that room once the stage placed the card `shown` px
 * wide: the px past the Wide size, all the map's. The size a body is told
 * (`shownCardSize`) is read without them, so a grown card's body still styles
 * as wide; a card the window held to 800 px or less grew by nothing.
 */
export function shownMapRoom(card: SizedCard, shown: number): { mapRoom?: number } {
  const grown = card.mapRoom ? shown - CARD_SIZES.wide : 0;
  return grown > 0 ? { mapRoom: grown } : {};
}

/**
 * The box over the part of the body in view, on a drawing `tall` px high
 * drawn at scale `k`. It ends with the drawing: the drawing is made from the
 * body's last read, taken in idle time, so a body that grew since is taller
 * than it, and a box sized by the body alone would hang past the map's end.
 */
export function mapViewBox(
  scrollTop: number,
  view: number,
  k: number,
  tall: number,
): { top: number; height: number } {
  const top = scrollTop * k;
  return { top, height: Math.max(0, Math.min(view * k, tall - top)) };
}

/**
 * Where a map lying over the body takes the pointer, as a `clip-path`: all of
 * its `height` px but the links, buttons and fields it covers by half their
 * width or more, which could not be pressed past its edge. `at` is the map's
 * top left corner in the body's content, where `controls` stand.
 */
export function pressedArea(
  height: number,
  controls: readonly (readonly [number, number, number, number])[],
  at: { left: number; top: number },
): string {
  const covered = controls
    .map(([left, top, width, tall]) => ({
      left: Math.max(0, left - at.left),
      right: Math.min(MAP_WIDTH, left + width - at.left),
      top: Math.max(0, top - at.top),
      bottom: Math.min(height, top + tall - at.top),
      width,
    }))
    .filter((c) => c.bottom > c.top && c.right - c.left >= c.width / 2);
  // Even-odd fills a hole that lies inside another, as an icon's does inside its button's, so the outer one stands alone.
  const holes = covered.filter(
    (c, i) =>
      !covered.some(
        (o, j) =>
          i !== j &&
          o.left <= c.left &&
          o.right >= c.right &&
          o.top <= c.top &&
          o.bottom >= c.bottom &&
          (j < i || o.right - o.left > c.right - c.left || o.bottom - o.top > c.bottom - c.top),
      ),
  );
  const box = (l: number, t: number, r: number, b: number) => `M${l} ${t}H${r}V${b}H${l}Z`;
  return `path(evenodd, "${[
    box(0, 0, MAP_WIDTH, height),
    ...holes.map((c) => box(c.left, c.top, c.right, c.bottom)),
  ].join("")}")`;
}
