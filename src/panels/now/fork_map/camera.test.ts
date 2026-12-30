import { describe, expect, it } from "vitest";
import {
  capOf,
  carriedOver,
  centreOf,
  fitOf,
  fittedCamera,
  framing,
  lookingAt,
  openingCamera,
  pxPerUnit,
  resized,
  shows,
  steppedTo,
  unionOf,
  viewBoxOf,
  viewPointOf,
} from "./camera";
import { zoomAbout } from "./vendor/media-zoom-core";

// FORK-2075: the project canvas's camera. The canvas fits the view, zooms
// about a point up to a cap that grows with the canvas, and a drawing that
// is swapped in keeps the chosen box where it was.

const stage = { width: 1000, height: 500 };
const wide = { x: -100, y: -50, width: 4000, height: 1000 };

describe("the canvas's camera", () => {
  it("fits the whole canvas in the view, centred", () => {
    const camera = fittedCamera(wide, stage);
    expect(camera.fit.scale).toBe(0.25);
    expect(viewBoxOf(camera, stage)).toEqual({ x: -100, y: -550, width: 4000, height: 2000 });
    expect(shows(camera, stage, wide)).toBe(true);
  });

  it("lets a wide canvas zoom until its words read, far past a photo's cap of 8", () => {
    const fit = fitOf({ x: 0, y: 0, width: 16000, height: 2000 }, stage);
    expect(fit.scale).toBe(0.0625);
    expect(capOf(fit)).toBeCloseTo(25.6);
    expect(capOf(fitOf({ x: 0, y: 0, width: 800, height: 400 }, stage))).toBe(8);
  });

  it("zooms about a point, which stays under the pointer", () => {
    const camera = fittedCamera(wide, stage);
    const anchor = { x: 700, y: 300 };
    const before = viewBoxOf(camera, stage);
    const under = {
      x: before.x + (anchor.x / stage.width) * before.width,
      y: before.y + (anchor.y / stage.height) * before.height,
    };
    const zoomed = { ...camera, zoom: zoomAbout(camera.zoom, anchor, 2, stage, camera.cap) };
    const after = viewPointOf(zoomed, under);
    expect(after.x).toBeCloseTo(anchor.x);
    expect(after.y).toBeCloseTo(anchor.y);
    expect(pxPerUnit(zoomed)).toBe(0.5);
  });

  it("brings a box to the middle at a reading size, and frames a stage whole", () => {
    const camera = fittedCamera(wide, stage);
    const box = { x: 3000, y: 400, width: 220, height: 90 };
    const near = lookingAt(camera, stage, box, 0.8);
    expect(shows(near, stage, box)).toBe(true);
    expect(viewPointOf(near, centreOf(box)).x).toBeCloseTo(500);
    const frame = { x: 1000, y: 150, width: 1500, height: 700 };
    const framed = framing(camera, stage, frame, 1);
    expect(shows(framed, stage, frame)).toBe(true);
    expect(pxPerUnit(framed)).toBeLessThanOrEqual(1);
    expect(pxPerUnit(framed)).toBeGreaterThan(camera.fit.scale);
  });

  it("opens a canvas too wide to read on the chosen box at a reading size, and a small one whole", () => {
    const head = { x: 3000, y: -150, width: 220, height: 70 };
    const box = { x: 3000, y: 0, width: 220, height: 90 };
    const opened = openingCamera(wide, stage, unionOf(head, box), 0.8);
    expect(pxPerUnit(opened)).toBeCloseTo(0.8);
    expect(shows(opened, stage, head)).toBe(true);
    expect(shows(opened, stage, box)).toBe(true);
    // The whole of a small canvas already reads, so it opens fitted.
    const small = { x: 0, y: 0, width: 1000, height: 400 };
    expect(openingCamera(small, stage, box, 0.8)).toEqual(fittedCamera(small, stage));
    expect(openingCamera(wide, stage, null, 0.8)).toEqual(fittedCamera(wide, stage));
  });

  it("steps to a stage whole when it reads, and to its first corner at a reading size when it does not", () => {
    const camera = fittedCamera(wide, stage);
    const small = { x: 400, y: 150, width: 700, height: 400 };
    const whole = steppedTo(camera, stage, small, 1, 0.8);
    expect(shows(whole, stage, small)).toBe(true);
    expect(pxPerUnit(whole)).toBe(1);
    const long = { x: 1000, y: 150, width: 2400, height: 400 };
    const corner = steppedTo(camera, stage, long, 1, 0.8);
    expect(pxPerUnit(corner)).toBeCloseTo(0.8);
    const at = viewPointOf(corner, { x: long.x, y: long.y });
    expect(at.x).toBeCloseTo(12 * 0.8);
    expect(at.y).toBeCloseTo(12 * 0.8);
  });

  it("holds the chosen box where it was when a new drawing is swapped in", () => {
    const camera = lookingAt(
      fittedCamera(wide, stage),
      stage,
      { x: 900, y: 200, width: 220, height: 90 },
      0.8,
    );
    const box = { x: 1200, y: 300, width: 220, height: 90 };
    const at = viewPointOf(camera, centreOf(box));
    // The canvas grew to the right and the box moved down a row.
    const grown = { ...wide, width: 4600 };
    const moved = { ...box, y: 402 };
    const next = carriedOver(camera, grown, stage, centreOf(box), centreOf(moved));
    expect(viewPointOf(next, centreOf(moved)).x).toBeCloseTo(at.x);
    expect(viewPointOf(next, centreOf(moved)).y).toBeCloseTo(at.y);
    expect(pxPerUnit(next)).toBeCloseTo(pxPerUnit(camera));
  });

  it("is the very same camera after a swap that moved neither the canvas nor the chosen box", () => {
    const camera = lookingAt(
      fittedCamera(wide, stage),
      stage,
      { x: 900, y: 200, width: 220, height: 90 },
      0.8,
    );
    const point = { x: 1310, y: 345 };
    expect(carriedOver(camera, { ...wide }, stage, point, { ...point })).toBe(camera);
  });

  it("keeps a fitted camera fitted through a swap and a resize", () => {
    const camera = fittedCamera(wide, stage);
    const grown = { ...wide, width: 4600 };
    expect(carriedOver(camera, grown, stage, { x: 0, y: 0 }, { x: 0, y: 0 })).toEqual(
      fittedCamera(grown, stage),
    );
    const larger = { width: 1600, height: 900 };
    expect(resized(camera, wide, stage, larger)).toEqual(fittedCamera(wide, larger));
  });

  it("keeps the middle of a zoomed view in the middle when the view changes size", () => {
    const camera = lookingAt(
      fittedCamera(wide, stage),
      stage,
      { x: 2000, y: 400, width: 0, height: 0 },
      1,
    );
    const larger = { width: 1400, height: 800 };
    const next = resized(camera, wide, stage, larger);
    expect(centreOf(viewBoxOf(next, larger)).x).toBeCloseTo(2000);
    expect(centreOf(viewBoxOf(next, larger)).y).toBeCloseTo(400);
    expect(pxPerUnit(next)).toBeCloseTo(1);
  });
});
