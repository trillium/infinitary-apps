// The shapes the copied wire router reads and writes. Glimmervoid declares them
// as zod contracts beside its board model; this module keeps only the fields
// the router touches, as plain types, so it needs no schema library.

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

interface LayoutWarning {
  text: string;
  elementIds: string[];
  kind: "plain" | "pair" | "crowded-side";
  mirrorText: string | null;
}

// The one limit the router reads: how many warnings it lists before
// summarising the rest.
const ROUTER_SETTINGS = Object.freeze({ layoutWarnings: 20 });

export type {
  LaidOutWire,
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
export { ROUTER_SETTINGS };
