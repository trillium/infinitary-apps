import { z } from "zod";

/**
 * What a card's page hands the window for the card's mini-map (docs/renderer.md,
 * "The card mini-map"): the shapes it draws and the names of its sections, in
 * the document's own pixels, never its markup. The bridge's half is
 * ./fork_frameMapScript.ts; the window draws the map (src/renderer/src/cards/fork_CardMiniMap.tsx).
 *
 * A shape is `[left, top, width, height, kind, color]`: `kind` is one of
 * FRAME_MAP_KINDS by its index, and `color` an index into the sketch's
 * `colors`. The caps bound one answer, not an author: a longer page keeps its
 * first shapes and names, in reading order.
 */
export const FRAME_MAP_SHAPES_MAX = 8_000;
export const FRAME_MAP_COLORS_MAX = 256;
export const FRAME_MAP_NAMES_MAX = 64;
/** The controls one answer names: the links, buttons and fields a press on the map must not take. */
export const FRAME_MAP_CONTROLS_MAX = 512;
/** A section's name as the map shows it: a heading's first words, never a passage. */
export const FRAME_MAP_NAME_MAX = 60;
/** The tallest page a sketch measures, in its own pixels; a card body never comes near it. */
export const FRAME_MAP_EXTENT_MAX = 1_000_000;

/**
 * The kinds of shape, by index: a line of words (`text`), a box's own
 * background (`fill`), a box's border (`edge`) and a picture, drawing or
 * other replaced element (`media`).
 */
export const FRAME_MAP_KINDS = ["text", "fill", "edge", "media"] as const;
export type FrameMapKind = (typeof FRAME_MAP_KINDS)[number];

/** What a pointer presses in a page or in the window's own rows. */
export const FRAME_MAP_CONTROLS =
  "a[href],button,input,select,textarea,label,summary,[role=button],[role=link],[tabindex='0'],[contenteditable=true]";

/** A color the page draws with, as eight hex digits (red, green, blue, alpha), which a canvas reads as written. */
export const FRAME_MAP_COLOR = /^#[0-9a-f]{8}$/;

/**
 * A section name's level: 1 to 4 for a heading of that rank and its
 * smaller ones, 5 for a folded section's own line (`summary`).
 */
export const FRAME_MAP_LEVEL_MAX = 5;

const extent = z.number().finite().min(-FRAME_MAP_EXTENT_MAX).max(FRAME_MAP_EXTENT_MAX);
const size = z.number().finite().nonnegative().max(FRAME_MAP_EXTENT_MAX);

export const frameMapSketchSchema = z.object({
  /** The page's own width and height, which the shapes sit inside. */
  width: size,
  height: size,
  colors: z.array(z.string().regex(FRAME_MAP_COLOR)).max(FRAME_MAP_COLORS_MAX),
  shapes: z
    .array(
      z.tuple([
        extent,
        extent,
        size,
        size,
        z
          .number()
          .int()
          .min(0)
          .max(FRAME_MAP_KINDS.length - 1),
        z
          .number()
          .int()
          .min(0)
          .max(FRAME_MAP_COLORS_MAX - 1),
      ]),
    )
    .max(FRAME_MAP_SHAPES_MAX),
  /** Each section's top, level and name, in reading order. */
  names: z
    .array(
      z.tuple([
        extent,
        z.number().int().min(1).max(FRAME_MAP_LEVEL_MAX),
        z.string().min(1).max(FRAME_MAP_NAME_MAX),
      ]),
    )
    .max(FRAME_MAP_NAMES_MAX),
  /** Each control's place, `[left, top, width, height]`, which a map over the page leaves to the pointer. */
  controls: z.array(z.tuple([extent, extent, size, size])).max(FRAME_MAP_CONTROLS_MAX),
});
export type FrameMapSketch = z.infer<typeof frameMapSketchSchema>;

/** The window's ask for a sketch, with the number its answer carries back. */
export type FrameMapRead = { type: "map-read"; document: string; seq: number };

/**
 * The two messages a page sends for the map, checked by the bridge's own
 * schema (./bridge.ts), which hands in its version marker and correlation id
 * so this file needs nothing from it: `map-sketch` answers a `map-read` of
 * that number, and `map-moved` says the page changed since, carrying nothing.
 */
export function frameMapMessages<F extends z.ZodType, S extends z.ZodType>(fm: F, seq: S) {
  return [
    z.object({
      fm,
      type: z.literal("map-sketch"),
      document: z.string(),
      seq,
      sketch: frameMapSketchSchema,
    }),
    z.object({ fm, type: z.literal("map-moved"), document: z.string() }),
  ] as const;
}
