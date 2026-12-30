/*
 * Third-party material: copied from Glimmervoid (https://github.com/johncwaters/glimmervoid),
 * commit 4daa9bdb4, public/whiteboard/media-zoom-core.ts
 * MIT License, Copyright (c) 2026 John C. Waters
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
// Edited here: the zoom cap is a last parameter of clampToStage, zoomAbout, panBy and toggleFitAbout, 8 as before when
// left out, since a project canvas is far wider than a photo and its cap grows with it; clampToStage is exported for
// a view whose stage changed size. Otherwise as copied.
export type MediaZoom = { scale: number; offsetX: number; offsetY: number };
type StageSize = { width: number; height: number };
export type StagePoint = { x: number; y: number };

export const FIT_ZOOM: MediaZoom = { scale: 1, offsetX: 0, offsetY: 0 };
export const MAX_MEDIA_SCALE = 8;
const DOUBLE_TAP_SCALE = 2;

export function clampToStage(zoom: MediaZoom, stage: StageSize, maxScale = MAX_MEDIA_SCALE): MediaZoom {
  const scale = Math.min(maxScale, Math.max(1, zoom.scale));
  const offsetX = Math.min(0, Math.max(stage.width * (1 - scale), zoom.offsetX));
  const offsetY = Math.min(0, Math.max(stage.height * (1 - scale), zoom.offsetY));
  return { scale, offsetX, offsetY };
}

export function isZoomedIn(zoom: MediaZoom): boolean {
  return zoom.scale > 1;
}

export function zoomAbout(zoom: MediaZoom, anchor: StagePoint, factor: number, stage: StageSize, maxScale = MAX_MEDIA_SCALE): MediaZoom {
  const scale = Math.min(maxScale, Math.max(1, zoom.scale * factor));
  const appliedFactor = scale / zoom.scale;
  return clampToStage({
    scale,
    offsetX: anchor.x - (anchor.x - zoom.offsetX) * appliedFactor,
    offsetY: anchor.y - (anchor.y - zoom.offsetY) * appliedFactor,
  }, stage, maxScale);
}

export function panBy(zoom: MediaZoom, deltaX: number, deltaY: number, stage: StageSize, maxScale = MAX_MEDIA_SCALE): MediaZoom {
  return clampToStage({ ...zoom, offsetX: zoom.offsetX + deltaX, offsetY: zoom.offsetY + deltaY }, stage, maxScale);
}

export function toggleFitAbout(zoom: MediaZoom, anchor: StagePoint, stage: StageSize, maxScale = MAX_MEDIA_SCALE): MediaZoom {
  if (isZoomedIn(zoom)) return FIT_ZOOM;
  return zoomAbout(zoom, anchor, DOUBLE_TAP_SCALE, stage, maxScale);
}

export function stagePointOf(zoom: MediaZoom, mediaPoint: StagePoint): StagePoint {
  return { x: zoom.offsetX + mediaPoint.x * zoom.scale, y: zoom.offsetY + mediaPoint.y * zoom.scale };
}

const WHEEL_LINE_PX = 33;
const WHEEL_PAGE_PX = 800;
const BROWSER_PINCH_PX_PER_NATURAL_LOG_SCALE = 100;

export function wheelViewWidthFactor(deltaY: number, deltaMode: number, wheelZoomStep: number): number {
  const pixelsPerUnit = deltaMode === 1 ? WHEEL_LINE_PX : deltaMode === 2 ? WHEEL_PAGE_PX : 1;
  const browserPinchFactor = Math.exp((deltaY * pixelsPerUnit) / BROWSER_PINCH_PX_PER_NATURAL_LOG_SCALE);
  return Math.min(wheelZoomStep, Math.max(1 / wheelZoomStep, browserPinchFactor));
}

export function wheelZoomFactor(deltaY: number, wheelZoomStep: number, deltaMode = 0): number {
  return 1 / wheelViewWidthFactor(deltaY, deltaMode, wheelZoomStep);
}
