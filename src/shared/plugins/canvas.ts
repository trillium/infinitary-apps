import { z } from "zod";

/**
 * A card body laid out as a pannable canvas (docs/card-authoring.md, "A card
 * as a canvas"): the host opens a copy of the body stamped with these
 * settings, and the frame lays it out at the card's Mac width on a surface
 * the phone's own zoom pans over.
 */

/** Where words wrap in a canvas whose text setting is `phone`, in points. */
export const CANVAS_PHONE_TEXT_WIDTH = 340;
/** The widths the canvas keeps: the narrowest card the Mac draws to the widest (`CARD_SIZES`). */
export const CANVAS_WIDTH_MIN = 320;
export const CANVAS_WIDTH_MAX = 1_040;
/** The least and most the keys zoom the canvas, as a multiple of its Mac layout. */
export const CANVAS_ZOOM_MIN = 0.1;
export const CANVAS_ZOOM_MAX = 4;

/**
 * What the phones open a card's pictures at (FORK-468's approved plan: words at the phone's width,
 * pictures at their own size, the overview map on, reading size to start): the settings the phone's
 * card host stamps, whatever the Mac's layout. The card's Mac width and the picture it opens at are
 * the host's own.
 */
export const PHONE_CANVAS = {
  text: "phone",
  pictures: "own",
  map: true,
  start: "reading",
} as const;

export const canvasStampSchema = z.strictObject({
  /** The card's Mac width, from `CARD_SIZES`: the canvas keeps the Mac's layout at it. */
  width: z.number().int().min(CANVAS_WIDTH_MIN).max(CANVAS_WIDTH_MAX),
  /** `phone` wraps words at `CANVAS_PHONE_TEXT_WIDTH`; `mac` keeps the Mac's measure. */
  text: z.enum(["phone", "mac"]),
  /** `own` draws a picture one pixel to one point; `mac` keeps the Mac's layout of it. */
  pictures: z.enum(["own", "mac"]),
  /** Whether the overview map shows in the corner. */
  map: z.boolean(),
  /** `reading` opens at reading size at `at`; `fit` opens at the whole width. */
  start: z.enum(["reading", "fit"]),
  /**
   * The host grows the frame to the whole canvas and pans and pinches it with
   * the phone's own scroll view, telling the frame what is in view
   * (`canvas-visible`) and taking its requests to move (`canvas-scroll`).
   * Absent, the frame is the view and scrolls itself.
   */
  hosted: z.boolean().optional(),
  /** Where it opens: the nth picture the body's pictures list holds, or the nth block. */
  at: z
    .union([
      z.strictObject({ picture: z.number().int().nonnegative() }),
      z.strictObject({ block: z.number().int().nonnegative() }),
    ])
    .optional(),
});
export type CanvasStamp = z.infer<typeof canvasStampSchema>;
