import type { SizedCard } from "./cardGeometry";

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
