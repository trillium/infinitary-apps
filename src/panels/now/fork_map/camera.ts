import {
  clampToStage,
  FIT_ZOOM,
  MAX_MEDIA_SCALE,
  type MediaZoom,
  type StagePoint,
} from "./vendor/media-zoom-core";

/**
 * The project canvas's camera (docs/project-stages.md, "The canvas"): the
 * whole drawing fitted to the view, then Glimmervoid's zoom over that fit
 * (`vendor/media-zoom-core.ts`), which zooms about a point, pans and never
 * leaves the drawing. Everything here is arithmetic; the view holds the state.
 */

export type Rect = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };

/** How the whole canvas sits in the view at zoom 1: pixels a canvas unit, and where its origin lands. */
export type Fit = { scale: number; offsetX: number; offsetY: number };

export type Camera = {
  fit: Fit;
  zoom: MediaZoom;
  /** The most the zoom may grow to. */
  cap: number;
};

/**
 * The closest look, in pixels a canvas unit: a title drawn at 14 units reads
 * at about 22 px. A wide canvas fits at a small fraction of that, so its cap
 * grows with it where a photo's stays at 8.
 */
const CLOSEST_PX_PER_UNIT = 1.6;

export function fitOf(bounds: Rect, stage: Size): Fit {
  const scale = Math.min(
    stage.width / Math.max(bounds.width, 1),
    stage.height / Math.max(bounds.height, 1),
  );
  return {
    scale,
    offsetX: (stage.width - bounds.width * scale) / 2 - bounds.x * scale,
    offsetY: (stage.height - bounds.height * scale) / 2 - bounds.y * scale,
  };
}

export function capOf(fit: Fit): number {
  return Math.max(MAX_MEDIA_SCALE, CLOSEST_PX_PER_UNIT / fit.scale);
}

export function fittedCamera(bounds: Rect, stage: Size): Camera {
  const fit = fitOf(bounds, stage);
  return { fit, zoom: FIT_ZOOM, cap: capOf(fit) };
}

export const pxPerUnit = (camera: Camera) => camera.fit.scale * camera.zoom.scale;

/** The part of the canvas the view shows, in canvas units: the drawing's `viewBox`. */
export function viewBoxOf(camera: Camera, stage: Size): Rect {
  const k = pxPerUnit(camera);
  return {
    x: -camera.zoom.offsetX / k - camera.fit.offsetX / camera.fit.scale,
    y: -camera.zoom.offsetY / k - camera.fit.offsetY / camera.fit.scale,
    width: stage.width / k,
    height: stage.height / k,
  };
}

/** Where a point of the canvas lands in the view, in pixels. */
export function viewPointOf(camera: Camera, point: StagePoint): StagePoint {
  const { fit, zoom } = camera;
  return {
    x: zoom.offsetX + (fit.offsetX + point.x * fit.scale) * zoom.scale,
    y: zoom.offsetY + (fit.offsetY + point.y * fit.scale) * zoom.scale,
  };
}

export const centreOf = (rect: Rect): StagePoint => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
});

/** Whether the view shows the whole of a rect. */
export function shows(camera: Camera, stage: Size, rect: Rect): boolean {
  const from = viewPointOf(camera, rect);
  const to = viewPointOf(camera, { x: rect.x + rect.width, y: rect.y + rect.height });
  return from.x >= 0 && from.y >= 0 && to.x <= stage.width && to.y <= stage.height;
}

/** The zoom that puts a point of the canvas at a point of the view, at a size in pixels a unit. */
function zoomHolding(
  fit: Fit,
  cap: number,
  stage: Size,
  point: StagePoint,
  at: StagePoint,
  size: number,
): MediaZoom {
  const scale = Math.min(cap, Math.max(1, size / fit.scale));
  return clampToStage(
    {
      scale,
      offsetX: at.x - (fit.offsetX + point.x * fit.scale) * scale,
      offsetY: at.y - (fit.offsetY + point.y * fit.scale) * scale,
    },
    stage,
    cap,
  );
}

/** The camera centred on a rect at a size in pixels a unit. */
export function lookingAt(camera: Camera, stage: Size, rect: Rect, size: number): Camera {
  const centre = { x: stage.width / 2, y: stage.height / 2 };
  return {
    ...camera,
    zoom: zoomHolding(camera.fit, camera.cap, stage, centreOf(rect), centre, size),
  };
}

/**
 * The camera a canvas opens with: the whole of it when its words read at that
 * size, and otherwise the whole of `rect`, no closer than the reading size. A
 * wide canvas fitted to a small view shows boxes nobody can read, so it opens
 * where the reader is and the corner map shows the rest.
 */
export function openingCamera(
  bounds: Rect,
  stage: Size,
  rect: Rect | null,
  readable: number,
): Camera {
  const fitted = fittedCamera(bounds, stage);
  return fitted.fit.scale >= readable || rect === null
    ? fitted
    : framing(fitted, stage, rect, readable);
}

/** The smallest rect that holds both. */
export function unionOf(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** How much of the view a framed rect may fill. */
const FRAMED_SHARE = 0.92;

/** The camera that shows the whole of a rect, never closer than `closest` pixels a unit. */
export function framing(camera: Camera, stage: Size, rect: Rect, closest: number): Camera {
  const size = Math.min(
    closest,
    (stage.width * FRAMED_SHARE) / Math.max(rect.width, 1),
    (stage.height * FRAMED_SHARE) / Math.max(rect.height, 1),
  );
  return lookingAt(camera, stage, rect, size);
}

/** Room kept around a frame's corner when the view starts there. */
const CORNER_MARGIN = 12;

/**
 * The camera stepped to a stage's frame: the whole frame, no closer than
 * `closest`, when its words still read at `readable` pixels a unit; and
 * otherwise the frame's first corner in the view's, at that size, since a
 * stage of many gates fitted to a small view cannot be read.
 */
export function steppedTo(
  camera: Camera,
  stage: Size,
  frame: Rect,
  closest: number,
  readable: number,
): Camera {
  const whole = framing(camera, stage, frame, closest);
  if (pxPerUnit(whole) >= readable) return whole;
  const corner = {
    x: frame.x - CORNER_MARGIN,
    y: frame.y - CORNER_MARGIN,
    width: stage.width / readable,
    height: stage.height / readable,
  };
  return lookingAt(camera, stage, corner, readable);
}

/**
 * The camera for a canvas that was drawn again, or a view that changed size:
 * a camera at the fit stays at the fit, and any other holds one point of the
 * canvas where it was in the view, at the size it had. `was` is that point
 * before and `now` after, since a box may have moved; a swapped-in drawing
 * then neither jumps nor rescales (docs/project-stages.md, "Stale while it
 * rechecks").
 */
export function carriedOver(
  previous: Camera,
  bounds: Rect,
  stage: Size,
  was: StagePoint,
  now: StagePoint,
): Camera {
  const next = fittedCamera(bounds, stage);
  if (previous.zoom.scale === 1) return next;
  // Nothing the camera reads moved: it stays exactly as it is, to the last digit.
  const sameFit =
    next.fit.scale === previous.fit.scale &&
    next.fit.offsetX === previous.fit.offsetX &&
    next.fit.offsetY === previous.fit.offsetY;
  if (sameFit && was.x === now.x && was.y === now.y) return previous;
  const at = viewPointOf(previous, was);
  const held = {
    x: Math.min(stage.width, Math.max(0, at.x)),
    y: Math.min(stage.height, Math.max(0, at.y)),
  };
  return { ...next, zoom: zoomHolding(next.fit, next.cap, stage, now, held, pxPerUnit(previous)) };
}

/**
 * The camera after the view changed size, or for a canvas shown again in a
 * view of another size: at the fit it stays at the fit, and otherwise the
 * middle of what it showed stays in the middle, at the size it had.
 */
export function resized(previous: Camera, bounds: Rect, was: Size, stage: Size): Camera {
  const next = fittedCamera(bounds, stage);
  if (previous.zoom.scale === 1) return next;
  const middle = centreOf(viewBoxOf(previous, was));
  return lookingAt(next, stage, { ...middle, width: 0, height: 0 }, pxPerUnit(previous));
}
