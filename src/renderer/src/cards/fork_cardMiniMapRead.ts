import {
  FRAME_MAP_COLORS_MAX,
  FRAME_MAP_CONTROLS,
  FRAME_MAP_CONTROLS_MAX,
  FRAME_MAP_KINDS,
  FRAME_MAP_NAME_MAX,
  FRAME_MAP_NAMES_MAX,
  FRAME_MAP_SHAPES_MAX,
  type FrameMapSketch,
} from "@shared/plugins/fork_frameMapSketch";
import { controllerOf } from "../plugins/frames/frameFocus";
import { type KeptRow, keptRowsOf, rowsListedIn, type ShapeInk } from "./fork_rowShapes";

/**
 * What a card's mini-map draws (docs/renderer.md, "The card mini-map"): the
 * shapes of the card's whole body and its section names, in the body's own
 * content pixels from the top of what it scrolls, read from the window's own
 * rows and from each frame's page (./fork_frameMapSketch.ts), whose sketch is
 * placed where its frame sits.
 */
export type BodySketch = {
  /** The width of the body's content box, which the shapes sit inside. */
  width: number;
  height: number;
  colors: string[];
  /** `[left, top, width, height, kind, color]`, as a frame's sketch has them. */
  shapes: [number, number, number, number, number, number][];
  names: { top: number; level: number; name: string }[];
  /** `[left, top, width, height]` of each link, button and field. */
  controls: [number, number, number, number][];
  /** Where the body's page stood when `controls` were read (`pageTopIn`). */
  pageTop: number;
  /** Whether every frame's page answered: one still loading stands as one block until it does. */
  answered: boolean;
};

const MEDIA = FRAME_MAP_KINDS.indexOf("media");
const FILL = FRAME_MAP_KINDS.indexOf("fill");
const EDGE = FRAME_MAP_KINDS.indexOf("edge");
const TEXT = FRAME_MAP_KINDS.indexOf("text");
/** A body holds its own rows and several frames, each up to a frame's cap. */
const BODY_SHAPES_MAX = FRAME_MAP_SHAPES_MAX * 3;
/**
 * A list longer than this stands on the map with one line to a row: its rows are then about two
 * pixels tall there, and all their shapes would leave none of BODY_SHAPES_MAX for its newest ones.
 */
const ROWS_WHOLE_MAX = 2_000;
const SKIP = "script,style,noscript,template,iframe,[data-inf-hats-mirror]";
const REPLACED = "img,canvas,video,object,embed";
/**
 * The space a long list stands in place of the rows it does not draw
 * (docs/renderer.md, "Long lists"), drawn as those rows' own shapes
 * (`placeUndrawn`), or as one faint block for a list that lends none.
 */
const UNDRAWN = "[data-card-mini-map-undrawn]";
/** The undrawn rows' block's alpha against a picture's: they stand for lines of words, not one solid thing. */
const UNDRAWN_SHARE = 0.4;
const HOLDS = `${REPLACED},${UNDRAWN},input,select,textarea,meter,progress`;
const SHAPED = "rect,circle,ellipse,path,polygon,polyline,line";
const LEVELS: Record<string, number> = { h1: 1, h2: 2, h3: 3, h4: 4, summary: 5 };
const SVG = "http://www.w3.org/2000/svg";

let paint: CanvasRenderingContext2D | null | undefined;
const hexes = new Map<string, string | null>();

/** A color as eight hex digits read back from a pixel, as the bridge reads its page's (FRAME_MAP_SCRIPT); null for one that draws nothing. */
function colorOf(value: string): string | null {
  if (!value || value === "none" || value === "transparent") return null;
  const known = hexes.get(value);
  if (known !== undefined) return known;
  if (paint === undefined) {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    paint = canvas.getContext("2d", { willReadFrequently: true });
  }
  let hex: string | null = null;
  if (paint) {
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = "rgba(0, 0, 0, 0)";
    paint.fillStyle = value;
    paint.fillRect(0, 0, 1, 1);
    const px = paint.getImageData(0, 0, 1, 1).data;
    if ((px[3] ?? 0) > 4)
      hex = `#${Array.from(px.slice(0, 4), (n) => n.toString(16).padStart(2, "0")).join("")}`;
  }
  hexes.set(value, hex);
  return hex;
}

/** An eight-digit color with its alpha times `share`. */
function fainter(hex: string | null, share: number): string | null {
  if (!hex) return null;
  const alpha = Math.round(Number.parseInt(hex.slice(7, 9), 16) * share);
  return alpha > 0 ? `${hex.slice(0, 7)}${alpha.toString(16).padStart(2, "0")}` : null;
}

/** Where the body's content starts in the window, and the window's pixels per body pixel. */
function contentBox(body: HTMLElement) {
  const rect = body.getBoundingClientRect();
  const scale = body.offsetWidth > 0 ? rect.width / body.offsetWidth : 1;
  const style = getComputedStyle(body);
  const padLeft = Number.parseFloat(style.paddingLeft) || 0;
  const padRight = Number.parseFloat(style.paddingRight) || 0;
  return {
    left: rect.left + (body.clientLeft + padLeft) * scale,
    top: rect.top + (body.clientTop - body.scrollTop) * scale,
    scale: scale > 0 ? scale : 1,
    width: Math.max(1, body.clientWidth - padLeft - padRight),
    height: body.scrollHeight,
  };
}

type Box = ReturnType<typeof contentBox>;

/**
 * How far down the body's content its first frame's page starts. A maximized card's bars leave and
 * come back as it scrolls, and the room they take above its words changes at once
 * (app/stage/fork_readingRoom.ts), so what was read before stands this much further on.
 */
export function pageTopIn(body: HTMLElement): number {
  const page = body.querySelector("iframe");
  if (!page) return 0;
  const box = contentBox(body);
  return (page.getBoundingClientRect().top - box.top) / box.scale;
}

class Collect {
  readonly colors: string[] = [];
  readonly shapes: BodySketch["shapes"] = [];
  readonly names: BodySketch["names"] = [];
  readonly controls: BodySketch["controls"] = [];
  private readonly index = new Map<string, number>();

  color(hex: string | null): number {
    if (!hex) return -1;
    const at = this.index.get(hex);
    if (at !== undefined) return at;
    if (this.colors.length >= FRAME_MAP_COLORS_MAX * 4) return -1;
    this.colors.push(hex);
    this.index.set(hex, this.colors.length - 1);
    return this.colors.length - 1;
  }

  add(left: number, top: number, width: number, height: number, kind: number, color: number) {
    if (color < 0 || !(width >= 0.5) || !(height >= 0.5)) return;
    if (this.shapes.length >= BODY_SHAPES_MAX) return;
    this.shapes.push([left, top, width, height, kind, color]);
  }

  name(top: number, level: number, name: string) {
    if (this.names.length < FRAME_MAP_NAMES_MAX * 2) this.names.push({ top, level, name });
  }

  control(left: number, top: number, width: number, height: number) {
    if (this.controls.length < FRAME_MAP_CONTROLS_MAX * 2 && width >= 1 && height >= 1)
      this.controls.push([left, top, width, height]);
  }
}

/** The theme's color for each ink a guessed row is laid out in. */
function inksOf(element: Element): Record<ShapeInk, string | null> {
  const style = getComputedStyle(element);
  const token = (name: string) => colorOf(style.getPropertyValue(name).trim());
  const strong = token("--fg-1") ?? colorOf(style.color);
  return {
    strong,
    quiet: token("--fg-3") ?? strong,
    accent: token("--accent") ?? strong,
    line: token("--line-1"),
    bubble: fainter(strong, 0.08),
    raised: token("--bg-3"),
  };
}

type Inks = ReturnType<typeof inksOf>;
/** What a kept row was read in: another width or theme draws it otherwise, so its words are asked again. */
const lookOf = (box: Box, inks: Inks) => `${Math.round(box.width)} ${Object.values(inks).join()}`;

/**
 * The rows a list's `space` stands for, each at its place in the list: as it
 * was last read, else as its words say it will draw. False for a list that
 * lends no rows.
 */
function placeUndrawn(space: Element, box: Box, into: Collect, inks: Inks): boolean {
  const list = space.parentElement;
  const rows = rowsListedIn(list);
  if (!list || !rows) return false;
  const above = rows.start > 0 && space === list.firstElementChild;
  const rect = space.getBoundingClientRect();
  const width = rect.width / box.scale;
  const left = (rect.left - box.left) / box.scale;
  const rtl = getComputedStyle(space).direction === "rtl";
  const kept = keptRowsOf(rows);
  const look = lookOf(box, inks);
  const shown = <Shape extends { 4: number }>(shapes: readonly Shape[]): readonly Shape[] => {
    if (rows.keys.length <= ROWS_WHOLE_MAX) return shapes;
    const line = shapes.find((shape) => shape[4] === TEXT);
    return line ? [line] : [];
  };
  let top = (rect.top - box.top) / box.scale;
  for (const key of above ? rows.keys.slice(0, rows.start) : rows.keys.slice(rows.end)) {
    const was = kept.get(key);
    const guess = rows.guess(key);
    if (was?.look === look) {
      for (const [x, y, w, h, kind, hex] of shown(was.shapes))
        into.add(x, top + y, w, h, kind, into.color(hex));
      for (const name of was.names) into.name(top + name.top, name.level, name.name);
    } else
      for (const [start, y, w, h, kind, ink] of shown(guess?.shapes ?? []))
        into.add(
          left + (rtl ? width - start - w : start),
          top + y,
          w,
          h,
          kind,
          into.color(inks[ink]),
        );
    top += (rows.measured.get(key) ?? guess?.height ?? 0) + rows.gap;
  }
  return true;
}

/** A drawn row of a listed list while the walk is inside it, and where its shapes began. */
type OpenRow = {
  element: Element;
  key: string;
  kept: Map<string, KeptRow>;
  shapes: number;
  names: number;
};

/** Whether `element` takes its place in the body, however faint: a frame has no opacity until its page is drawn. */
function placed(element: Element, body: HTMLElement): boolean {
  return (
    element.checkVisibility() &&
    getComputedStyle(element).visibility === getComputedStyle(body).visibility
  );
}

/**
 * Whether `element` shows in the body once the body does: the stage brings a card in from no
 * opacity, and a map read then is drawn for the card at rest. The walk leaves out all a hidden
 * element holds, so each is asked only about itself.
 */
const seen = (element: Element, body: HTMLElement): boolean =>
  placed(element, body) && getComputedStyle(element).opacity !== "0";

/**
 * The window's own rows in the body, every frame left out: the same shapes
 * and names the bridge reads from a page (FRAME_MAP_SCRIPT), by the same
 * rules, and the rows a long list does not draw by their own shapes. A drawn
 * row's shapes are kept as it is read, for the map to draw once it is not.
 */
function readHostShapes(body: HTMLElement, box: Box, into: Collect): void {
  const place = (rect: DOMRect, kind: number, hex: string | null) =>
    into.add(
      (rect.left - box.left) / box.scale,
      (rect.top - box.top) / box.scale,
      rect.width / box.scale,
      rect.height / box.scale,
      kind,
      into.color(hex),
    );
  const inks = inksOf(body);
  const look = lookOf(box, inks);
  const drawnRows = new Map<Element, Pick<OpenRow, "key" | "kept">>();
  let row: OpenRow | null = null;
  const keep = ({ element, key, kept, shapes, names }: OpenRow) => {
    const top = (element.getBoundingClientRect().top - box.top) / box.scale;
    kept.set(key, {
      look,
      shapes: into.shapes
        .slice(shapes)
        .map(([x, y, w, h, kind, color]) => [x, y - top, w, h, kind, into.colors[color] ?? ""]),
      names: into.names.slice(names).map((name) => ({ ...name, top: name.top - top })),
    });
  };
  const textColor = new Map<Element, string | null>();
  const range = document.createRange();
  const walk = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (node.parentElement?.matches(HOLDS)) return NodeFilter.FILTER_REJECT;
      if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
      return node.matches(SKIP) || !seen(node, body)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (row && !row.element.contains(node)) {
      keep(row);
      row = null;
    }
    if (node instanceof Element) {
      const listed = rowsListedIn(node);
      if (listed) {
        const kept = keptRowsOf(listed);
        let at = listed.start;
        for (const child of node.children) {
          const key = child.matches(UNDRAWN) ? undefined : listed.keys[at++];
          if (key !== undefined) drawnRows.set(child, { key, kept });
        }
      }
      const drawn = drawnRows.get(node);
      if (drawn)
        row = {
          element: node,
          ...drawn,
          shapes: into.shapes.length,
          names: into.names.length,
        };
      if (node.matches(FRAME_MAP_CONTROLS)) {
        const at = node.getBoundingClientRect();
        into.control(
          (at.left - box.left) / box.scale,
          (at.top - box.top) / box.scale,
          at.width / box.scale,
          at.height / box.scale,
        );
      }
      const style = getComputedStyle(node);
      if (node.namespaceURI === SVG) {
        if (!node.matches(SHAPED)) continue;
        const fill = colorOf(style.fill);
        if (fill) place(node.getBoundingClientRect(), FILL, fill);
        else if (Number.parseFloat(style.strokeWidth) > 0)
          place(node.getBoundingClientRect(), EDGE, colorOf(style.stroke));
        continue;
      }
      if (node.matches(REPLACED)) {
        place(node.getBoundingClientRect(), MEDIA, colorOf(style.color));
        continue;
      }
      if (node.matches(UNDRAWN)) {
        if (placeUndrawn(node, box, into, inks)) continue;
        place(node.getBoundingClientRect(), MEDIA, fainter(colorOf(style.color), UNDRAWN_SHARE));
        continue;
      }
      const background = colorOf(style.backgroundColor);
      if (background) place(node.getBoundingClientRect(), FILL, background);
      for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
        if (
          Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) >= 1 &&
          style.getPropertyValue(`border-${side.toLowerCase()}-style`) !== "none"
        ) {
          const edge = colorOf(style.getPropertyValue(`border-${side.toLowerCase()}-color`));
          if (edge) {
            place(node.getBoundingClientRect(), EDGE, edge);
            break;
          }
        }
      }
      const level = LEVELS[node.localName];
      if (level && !(level < 5 && node.parentElement?.closest("summary"))) {
        const name = (node.textContent ?? "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, FRAME_MAP_NAME_MAX);
        if (name) into.name((node.getBoundingClientRect().top - box.top) / box.scale, level, name);
      }
      continue;
    }
    const parent = node.parentElement;
    if (!parent || !/\S/.test(node.textContent ?? "")) continue;
    let hex = textColor.get(parent);
    if (hex === undefined) {
      const look = getComputedStyle(parent);
      hex = colorOf(parent.namespaceURI === SVG ? look.fill : look.color);
      textColor.set(parent, hex);
    }
    if (!hex) continue;
    range.selectNodeContents(node);
    for (const line of range.getClientRects()) place(line, TEXT, hex);
  }
  if (row) keep(row);
}

/** A frame's sketch, placed where the frame sits in the body and scaled by the frame's own zoom. */
function placeFrame(
  frame: { left: number; top: number; scale: number },
  sketch: FrameMapSketch,
  into: Collect,
): void {
  const colors = sketch.colors.map((hex) => into.color(hex));
  for (const [left, top, width, height, kind, color] of sketch.shapes)
    into.add(
      frame.left + left * frame.scale,
      frame.top + top * frame.scale,
      width * frame.scale,
      height * frame.scale,
      kind,
      colors[color] ?? -1,
    );
  for (const [top, level, name] of sketch.names)
    into.name(frame.top + top * frame.scale, level, name);
  for (const [left, top, width, height] of sketch.controls)
    into.control(
      frame.left + left * frame.scale,
      frame.top + top * frame.scale,
      width * frame.scale,
      height * frame.scale,
    );
}

/**
 * Reads the whole body: the window's rows at once, then each frame's page.
 * Where each frame sits is measured before any page answers, so a scroll
 * while they answer moves nothing. A frame with no page to ask, or one that
 * does not answer, is drawn as one block.
 */
export async function readBodySketch(body: HTMLElement): Promise<BodySketch> {
  const box = contentBox(body);
  const pageTop = pageTopIn(body);
  const into = new Collect();
  readHostShapes(body, box, into);
  const frames = Array.from(body.querySelectorAll("iframe")).flatMap((frame) => {
    if (!placed(frame, body)) return [];
    const rect = frame.getBoundingClientRect();
    const at = {
      left: (rect.left - box.left) / box.scale + frame.clientLeft,
      top: (rect.top - box.top) / box.scale + frame.clientTop,
      width: rect.width / box.scale,
      height: rect.height / box.scale,
      scale: frame.clientWidth > 0 ? rect.width / box.scale / frame.offsetWidth : 1,
      color: colorOf(getComputedStyle(frame).color),
    };
    return [{ at, ask: controllerOf(frame)?.map.read() }];
  });
  let answered = true;
  for (const { at, ask } of frames) {
    const sketch = ask ? await ask : undefined;
    if (ask && !sketch) answered = false;
    if (sketch) placeFrame(at, sketch, into);
    else into.add(at.left, at.top, at.width, at.height, MEDIA, into.color(at.color));
  }
  into.names.sort((a, b) => a.top - b.top);
  return {
    width: box.width,
    height: box.height,
    colors: into.colors,
    shapes: into.shapes,
    names: into.names.slice(0, FRAME_MAP_NAMES_MAX),
    controls: into.controls,
    pageTop,
    answered,
  };
}
