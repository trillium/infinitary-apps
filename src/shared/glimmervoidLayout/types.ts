/*
 * Third-party material, adapted: the shapes the copied wire router reads and writes, as plain
 * types. Glimmervoid (https://github.com/johncwaters/glimmervoid, commit 4daa9bdb4) declares them
 * as zod contracts: LaidOutWire, RememberedRoute and LayoutWarning in
 * shared/contracts/whiteboard-tiles.ts, Wire in shared/contracts/whiteboard.ts, and the warning
 * cap in shared/whiteboard-constants.ts. Only the fields the router touches are kept.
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

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PlacedBox extends Rect {
  kind: "box";
  id: string;
}

type Side = "left" | "right" | "top" | "bottom";

interface WirePoint {
  x: number;
  y: number;
}

type WireEnd = string | WirePoint;

type WireTone = "plain" | "fail" | "join";

interface Wire {
  id: string;
  from: WireEnd;
  to: WireEnd;
  dashed: boolean;
  flow: boolean;
  tone: WireTone;
  width: "thin" | "bold";
  arrows: "none" | "end" | "both";
  route: "elbow" | "sharp" | "curved";
  label: string | null;
  via: WirePoint[];
  fromSide: Side | null;
  toSide: Side | null;
}

interface LaidOutWire {
  kind: "wire";
  id: string;
  path: string;
  start: WirePoint;
  end: WirePoint;
  label: string | null;
  labelAt: WirePoint;
  isDashed: boolean;
  isFlowing: boolean;
  isBold: boolean;
  tone: WireTone;
  hasArrowhead: boolean;
  hasStartArrowhead: boolean;
  route: Wire["route"];
  bends: WirePoint[];
  joinAt: WirePoint | null;
}

interface RememberedRoute {
  wireKey: string;
  exitSide: Side;
  entrySide: Side;
  start: WirePoint;
  end: WirePoint;
  points: WirePoint[];
  isRouted: boolean;
}

/** The problems a person would call wrong in the drawing, as opposed to a crossing or a bend. */
type LayoutFault =
  | "box-overlap"
  | "title-covered"
  | "wire-through-box"
  | "title-cut"
  | "label-no-spot";

interface LayoutWarning {
  text: string;
  elementIds: string[];
  kind: "plain" | "pair" | "crowded-side";
  mirrorText: string | null;
  /** Set on a warning that is a fault; its elementIds are the boxes, frame or wire it names, in the order the text names them. */
  fault?: LayoutFault;
  /** A cut title's fix: the narrowest box width, in the same steps the router tries, that holds the title whole. */
  fitWidth?: number;
}

// The one limit the router reads: how many warnings it lists before
// summarising the rest.
const WHITEBOARD_LIMITS = Object.freeze({ layoutWarnings: 20 });

export type {
  LaidOutWire,
  LayoutFault,
  LayoutWarning,
  PlacedBox,
  Rect,
  RememberedRoute,
  Side,
  Wire,
  WireEnd,
  WirePoint,
  WireTone,
};
export { WHITEBOARD_LIMITS };
