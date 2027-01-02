import { parseDocument } from "htmlparser2";
import { z } from "zod";
import type { DomNode } from "./cardHeadings";
import {
  cellsOfText,
  DiagramInputError,
  type DiagramLayout,
  type LaidOutBox,
  layoutDiagram,
  lineWidthOf,
  WHITEBOARD_LIMITS,
} from "./glimmervoidLayout/index";
import { HOST_STYLE_ATTRIBUTE, HOST_STYLE_AUTHORED, HOST_STYLE_OPENING } from "./hostStyle";

/**
 * A card's figure of boxes and wires, written as data and drawn by the app
 * (docs/card-authoring.md, "Diagrams"). The author writes
 * `<script type="application/json" data-inf-diagram>` inside a `<figure>` with an
 * `aria-label`; emit_card's body step replaces the block with inline SVG in theme
 * tokens, before the shape lint and the size checks read the body, so every reader
 * gets a still drawing and no reader needs a new part.
 *
 * Faults - a drawing a person would call wrong - refuse the card with each fault and
 * its fix. Notes - crossings, bends, crowded sides - never refuse; the emit answer
 * names them so the author can move a box.
 */

const SIDES = ["left", "right", "top", "bottom"] as const;
const STATES = ["ok", "warn", "danger", "idle"] as const;

/** A full-width figure is 750 units; a wider drawing would shrink its type under 11 px. */
export const DIAGRAM_MAX_WIDTH = 750;
/**
 * A wide drawing past this many units is also drawn top to bottom. It is 288 / 0.88: the
 * widest drawing whose 12.5 px labels stay at 11 px in the narrowest phone column, 288 px.
 */
export const DIAGRAM_TALL_FROM_WIDTH = 327;
/** The top-to-bottom drawing's own cap, so its labels stay readable in a 288 px column. */
export const DIAGRAM_TALL_MAX_WIDTH = 320;
/** The tall drawing shows when the frame is narrower than this share of the wide drawing's width: 11 / 12.5. */
const TALL_SHOWS_BELOW = 0.88;
/** The approved plan's box: a title and up to six lines. */
const MAX_BOX_LINES = 6;

// i18n-exempt: served to the agent that wrote the diagram, so it stays English
const idSchema = z.string().regex(/^[A-Za-z0-9_-]+$/, "an id is letters, digits, - or _");
const textSchema = z.string().min(1);
const sideSchema = z.enum(SIDES);

const placeSchema = z.union([
  z.literal("aside"),
  z.literal("step"),
  z.strictObject({
    at: z.tuple([z.number().finite(), z.number().finite()]),
  }),
  z.strictObject({
    near: z.strictObject({
      of: idSchema,
      side: sideSchema,
      gap: z.number().min(0).optional(),
    }),
  }),
]);

const boxSchema = z.strictObject({
  id: idSchema,
  title: textSchema,
  lines: z.array(textSchema).max(MAX_BOX_LINES).optional(),
  place: placeSchema,
  width: z.number().positive().optional(),
  lit: z.boolean().optional(),
  state: z.enum(STATES).optional(),
  covers: z.array(idSchema).optional(),
});

const frameSchema = z.strictObject({
  id: idSchema,
  title: textSchema,
  contains: z.array(idSchema).min(1),
});

const wireSchema = z.strictObject({
  from: idSchema,
  to: idSchema,
  label: textSchema.optional(),
  dashed: z.boolean().optional(),
  sides: z.tuple([sideSchema, sideSchema]).optional(),
});

const diagramSchema = z.strictObject({
  boxes: z.array(boxSchema).min(1),
  frames: z.array(frameSchema).optional(),
  wires: z.array(wireSchema).optional(),
  /**
   * The project canvas (docs/project-stages.md, "On a card"): a drawing the reader opens and
   * pans, so the width cap that keeps a card figure's type at 11 px does not apply to it.
   */
  canvas: z.boolean().optional(),
});

type Diagram = z.infer<typeof diagramSchema>;
/** A diagram as its block holds it, for a caller that builds one in code. */
export type CardDiagram = Diagram;

/** How the project canvas draws one box beyond a card diagram's own looks. */
export interface CanvasLook {
  /** A goal: a dashed outline on the quieter surface. */
  dashed?: boolean;
  /** Finished work: quieter words. */
  dim?: boolean;
  /** What the box is, for the page that draws the canvas (`data-kind`). */
  kind?: string;
}

/** A stack of finished work on the project canvas: the cards behind its top one, and its title. */
export interface CanvasPile {
  id: string;
  title: string;
  /** The top card's box. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** How many cards it holds while stacked; null while it is open, when only its title draws. */
  count: number | null;
}

/** One diagram drawn alone, with its layout. */
export interface DrawnCanvas {
  svg: string;
  layout: DiagramLayout;
  /** The drawing's own extent, with its margin. */
  extent: { x: number; y: number; width: number; height: number };
  notes: string[];
}

/** The fields a diagram block takes, as a refusal quotes them. */
// i18n-exempt: served to the agent that wrote the diagram, so it stays English
const FIELD_LIST =
  'boxes (id, title, lines up to 6, place: {"at":[x,y]} or {"near":{"of","side","gap"}} or "aside" or "step", width, lit on at most one box, state ok|warn|danger|idle, covers), frames (id, title, contains), wires (from, to, label, dashed, sides [fromSide, toSide])';

export interface DiagramReport {
  /** What a person would call wrong; each refuses the card. */
  faults: string[];
  /** Crossings, bends and crowded sides; named in the emit answer, never refused. */
  notes: string[];
}

/** The body with each diagram block drawn, and what the drawings' layouts found. */
export interface DrawnDiagrams {
  body: string;
  notes: string[];
}

/** A diagram block the app cannot draw: carries every refusal, ready to say. */
export class DiagramRefusedError extends Error {
  constructor(readonly refusals: string[]) {
    super(refusals.join(" "));
    this.name = "DiagramRefusedError";
  }
}

type Element = DomNode & {
  attribs?: Record<string, string>;
  parent?: Element | null;
  startIndex?: number | null;
  endIndex?: number | null;
};

function textOf(node: Element): string {
  return (node.children ?? []).map((child) => (child as { data?: string }).data ?? "").join("");
}

function escapeText(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function escapeAttribute(text: string): string {
  return escapeText(text).replaceAll('"', "&quot;");
}

function pathOf(error: z.core.$ZodIssue): string {
  // i18n-exempt: served to the agent that wrote the diagram, so it stays English
  return error.path.length > 0 ? error.path.join(".") : "the block";
}

function parsedDiagram(label: string, json: string): Diagram {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (error) {
    // i18n-exempt: served to the agent that wrote the diagram, so it stays English
    throw new DiagramRefusedError([
      `Diagram "${label}" is not JSON (${(error as Error).message}); write one object with ${FIELD_LIST}.`,
    ]);
  }
  const parsed = diagramSchema.safeParse(raw);
  if (!parsed.success) {
    // i18n-exempt: served to the agent that wrote the diagram, so it stays English
    throw new DiagramRefusedError(
      parsed.error.issues
        .slice(0, 6)
        .map(
          (issue) =>
            `Diagram "${label}" ${pathOf(issue)}: ${issue.message}. Fields: ${FIELD_LIST}.`,
        ),
    );
  }
  const litCount = parsed.data.boxes.filter((box) => box.lit).length;
  if (litCount > 1)
    // i18n-exempt: served to the agent that wrote the diagram, so it stays English
    throw new DiagramRefusedError([
      `Diagram "${label}" lights ${litCount} boxes; light one at most, the figure's one focal point.`,
    ]);
  return parsed.data;
}

// Wires are named by their ends in a warning, so the author can find the one it means.
function wireIdsOf(diagram: Diagram): string[] {
  const taken = new Set([
    ...diagram.boxes.map((box) => box.id),
    ...(diagram.frames ?? []).map((frame) => frame.id),
  ]);
  return (diagram.wires ?? []).map((wire) => {
    let id = `${wire.from}->${wire.to}`;
    while (taken.has(id)) id += "'";
    taken.add(id);
    return id;
  });
}

function layoutOf(
  label: string,
  diagram: Diagram,
  wireIds: readonly string[],
  tall: boolean,
): DiagramLayout {
  const named = tall ? "down" : "single";
  try {
    return layoutDiagram({
      direction: tall ? "down" : "across",
      boxes: diagram.boxes.map((box) => ({
        id: box.id,
        title: box.title,
        ...(box.lines ? { lines: box.lines } : {}),
        ...(box.width ? { width: box.width } : {}),
        place:
          typeof box.place === "string"
            ? box.place === "step"
              ? "plan"
              : "aside"
            : "at" in box.place
              ? { at: { x: box.place.at[0], y: box.place.at[1] } }
              : { near: box.place.near },
      })),
      ...(diagram.frames ? { frames: diagram.frames } : {}),
      wires: (diagram.wires ?? []).map((wire, index) => ({
        id: wireIds[index] ?? `wire-${index}`,
        from: wire.from,
        to: wire.to,
        ...(wire.label ? { label: wire.label } : {}),
        ...(wire.dashed ? { dashed: true } : {}),
        // Sides written for the wide drawing point the wrong way in the tall one.
        ...(wire.sides && !tall ? { fromSide: wire.sides[0], toSide: wire.sides[1] } : {}),
      })),
    });
  } catch (error) {
    if (error instanceof DiagramInputError)
      // i18n-exempt: served to the agent that wrote the diagram, so it stays English
      throw new DiagramRefusedError([`${nameOf(label, named)}: ${error.message}.`]);
    throw error;
  }
}

function purposeOf(diagram: Diagram): Set<string> {
  const covered = new Set<string>();
  for (const box of diagram.boxes)
    for (const other of box.covers ?? []) {
      covered.add(`${box.id}|${other}`);
      covered.add(`${other}|${box.id}`);
    }
  return covered;
}

const FRAME_TITLE_INSET = 12;
/** A frame's title is drawn at 11 px in a mono face, 0.6 em a cell. */
const FRAME_TITLE_CELL = 11 * 0.6;

/** A frame's title is drawn this far in from its left edge; it must end this far in from the right. */
function frameTitleWidthOf(title: string): number {
  return cellsOfText(title) * FRAME_TITLE_CELL + FRAME_TITLE_INSET * 2;
}

/** How a fault names its diagram; a figure with two drawings says which one the fault is in. */
function nameOf(label: string, drawing: "across" | "down" | "single"): string {
  // i18n-exempt: served to the agent that wrote the diagram, so it stays English
  const base = `Diagram "${label}"`;
  // i18n-exempt: served to the agent that wrote the diagram, so it stays English
  if (drawing === "across") return `${base} (left-to-right drawing)`;
  // i18n-exempt: served to the agent that wrote the diagram, so it stays English
  if (drawing === "down") return `${base} (top-to-bottom drawing)`;
  return base;
}

function classified(
  label: string,
  diagram: Diagram,
  layout: DiagramLayout,
  named: "across" | "down" | "single",
  maxWidth: number,
): DiagramReport {
  const covered = purposeOf(diagram);
  const faults: string[] = [];
  const notes: string[] = [];
  const tall = named === "down";
  const at = nameOf(label, named);
  // Every warning, not the capped list: a fault listed after many crossings must still refuse.
  for (const warning of layout.allWarnings) {
    const [first = "", second = ""] = warning.elementIds;
    switch (warning.fault) {
      case "box-overlap":
        if (covered.has(`${first}|${second}`)) break;
        faults.push(
          // i18n-exempt: served to the agent that wrote the diagram, so it stays English
          `${at}: box ${first} overlaps box ${second}. Move one with place near or at, or name the other in covers if the overlap is meant.`,
        );
        break;
      case "title-covered":
        if (covered.has(`${first}|${second}`)) break;
        faults.push(
          // i18n-exempt: served to the agent that wrote the diagram, so it stays English
          `${at}: box ${first} covers the title of frame ${second}. Move the box, or add it to that frame's contains.`,
        );
        break;
      case "wire-through-box":
        faults.push(
          // i18n-exempt: served to the agent that wrote the diagram, so it stays English
          `${at}: wire ${first} runs through box ${second}. Move that box off the line, or set the wire's sides.`,
        );
        break;
      case "title-cut":
        faults.push(
          // i18n-exempt: served to the agent that wrote the diagram, so it stays English
          `${at}: box ${first}'s title is cut mid-word. ${warning.fitWidth && !tall ? `Set width ${warning.fitWidth}` : "Shorten the title or break it with a space"}.`,
        );
        break;
      case "label-no-spot":
        faults.push(
          // i18n-exempt: served to the agent that wrote the diagram, so it stays English
          `${at}: the label of wire ${first} has no clear spot and would draw over a box, a wire or another label. Shorten the label, drop it, or give the wire's boxes more room between them.`,
        );
        break;
      default:
        notes.push(warning.text);
    }
  }
  for (const frame of layout.frames) {
    const needed = frameTitleWidthOf(frame.title);
    if (needed > frame.width)
      faults.push(
        // i18n-exempt: served to the agent that wrote the diagram, so it stays English
        `${at}: the title of frame ${frame.id} needs ${Math.ceil(needed)} units and its frame is ${Math.ceil(frame.width)}. Shorten the title, or put a wider box in the frame.`,
      );
  }
  const width = extentOf(layout).width;
  if (width > maxWidth)
    faults.push(
      tall
        ? // i18n-exempt: served to the agent that wrote the diagram, so it stays English
          `${at} is ${width} units wide; past ${maxWidth} its text would draw under 11 px on a phone. Shorten wire labels or titles, or split the figure.`
        : // i18n-exempt: served to the agent that wrote the diagram, so it stays English
          `${at} is ${width} units wide; past ${maxWidth} its text would draw under 11 px. Give boxes a smaller width, place them closer or in rows, or split the figure.`,
    );
  const shown = notes.slice(0, WHITEBOARD_LIMITS.layoutWarnings);
  return {
    faults,
    // i18n-exempt: served to the agent that wrote the diagram, so it stays English
    notes: [
      ...shown.map((note) => `${at}: ${note}.`),
      ...(notes.length > shown.length ? [`${at}: and ${notes.length - shown.length} more.`] : []),
    ],
  };
}

const VIEW_PADDING = 12;

/** The drawing's own extent plus a margin, not the layout's canvas bounds, which reach back to the origin. */
function extentOf(
  layout: DiagramLayout,
  piles: readonly CanvasPile[] = [],
): { x: number; y: number; width: number; height: number } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const pile of piles) {
    const spread = pile.count === null ? 0 : PILE_SPREAD * 2;
    xs.push(pile.x, pile.x + pile.width + spread);
    ys.push(pile.y - PILE_TITLE_HEIGHT, pile.y + pile.height + spread);
  }
  for (const frame of layout.frames) {
    // A title wider than its frame is a fault; the drawing still counts it, so nothing is clipped.
    xs.push(frame.x + frameTitleWidthOf(frame.title) - FRAME_TITLE_INSET);
  }
  for (const rect of [...layout.boxes, ...layout.frames]) {
    xs.push(rect.x, rect.x + rect.width);
    ys.push(rect.y, rect.y + rect.height);
  }
  for (const wire of layout.wires) {
    for (const point of [wire.start, wire.end, ...wire.bends]) {
      xs.push(point.x);
      ys.push(point.y);
    }
    // A routed wire's detour corners live only in its path; left out, the viewBox clips them.
    const numbers = wire.path.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    for (let index = 0; index + 1 < numbers.length; index += 2) {
      xs.push(numbers[index] ?? 0);
      ys.push(numbers[index + 1] ?? 0);
    }
    if (wire.label) {
      const half = lineWidthOf(wire.label) / 2;
      xs.push(wire.labelAt.x - half, wire.labelAt.x + half);
      ys.push(wire.labelAt.y - 12, wire.labelAt.y + 4);
    }
  }
  const left = Math.floor(Math.min(...xs)) - VIEW_PADDING;
  const top = Math.floor(Math.min(...ys)) - VIEW_PADDING;
  return {
    x: left,
    y: top,
    width: Math.ceil(Math.max(...xs)) + VIEW_PADDING - left,
    height: Math.ceil(Math.max(...ys)) + VIEW_PADDING - top,
  };
}

/** How far each card behind a stack's top card shows past it, as Glimmervoid spreads a stack. */
const PILE_SPREAD = 6;
/** The room a stack's title takes above its top card: a frame's title strip. */
const PILE_TITLE_HEIGHT = 26;

function pileSvg(pile: CanvasPile): string {
  const behind =
    pile.count === null
      ? ""
      : [2, 1]
          .map(
            (step) =>
              `<rect x="${pile.x + step * PILE_SPREAD}" y="${pile.y + step * PILE_SPREAD}" width="${pile.width}" height="${pile.height}" rx="6" style="fill:var(--bg-1);stroke:var(--line-2)"/>`,
          )
          .join("");
  const title = `<text x="${pile.x}" y="${pile.y - 9}" style="font:11px var(--font-mono);fill:var(--fg-3)">${escapeText(pile.title)}</text>`;
  return `<g data-stack="${escapeAttribute(pile.id)}"${pile.count === null ? "" : ' data-stacked=""'}>${behind}${title}</g>`;
}

const STATE_FILL: Record<(typeof STATES)[number], string> = {
  ok: "var(--ok)",
  warn: "var(--warn)",
  danger: "var(--danger)",
  idle: "var(--idle)",
};

function boxSvg(box: LaidOutBox, spec: Diagram["boxes"][number], look: CanvasLook = {}): string {
  const lit = spec.lit === true;
  const quiet = look.dashed === true || look.dim === true;
  const rect = `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="6" style="fill:${lit ? "var(--accent-dim)" : quiet ? "var(--bg-1)" : "var(--bg-2)"};stroke:${lit ? "var(--accent)" : "var(--line-2)"}" stroke-width="${lit ? 1.5 : 1}"${look.dashed ? ' stroke-dasharray="5 4"' : ""}/>`;
  const stepY = box.stepLabel ? 18 : 0;
  const step = box.stepLabel
    ? `<text x="${box.x + 12}" y="${box.y + 20}" style="font:11px var(--font-mono);fill:var(--fg-3)">${escapeText(box.stepLabel)}</text>`
    : "";
  const titles = box.titleLines
    .map(
      (line, index) =>
        `<text x="${box.x + 12}" y="${box.y + 12 + stepY + 15 + index * 20}" style="font:600 14px var(--font-mono);fill:${look.dim ? "var(--fg-3)" : "var(--fg-1)"}">${escapeText(line)}</text>`,
    )
    .join("");
  const bodyTop = box.y + 12 + stepY + box.titleLines.length * 20;
  const lines = box.bodyLines
    .map(
      (line, index) =>
        `<text x="${box.x + 12}" y="${bodyTop + 13 + index * 18}" style="font:12.5px var(--font-mono);fill:var(--fg-2)">${escapeText(line)}</text>`,
    )
    .join("");
  // The design skill draws idle as an unfilled --idle ring and every other state as a filled dot.
  const dotStyle =
    spec.state === "idle"
      ? "fill:none;stroke:var(--idle)"
      : `fill:${spec.state ? STATE_FILL[spec.state] : "none"}`;
  const dot = spec.state
    ? `<circle cx="${box.x + box.width - 14}" cy="${box.y + 14}" r="4.5" style="${dotStyle}"${spec.state === "idle" ? ' stroke-width="1.5"' : ""}/>`
    : "";
  const kind = look.kind ? ` data-kind="${escapeAttribute(look.kind)}"` : "";
  return `<g data-box="${escapeAttribute(box.id)}"${kind}>${rect}${step}${titles}${lines}${dot}</g>`;
}

function svgOf(
  label: string,
  diagram: Diagram,
  layout: DiagramLayout,
  extra: {
    attributes: string;
    maxWidth: number;
    markerId: string;
    looks?: ReadonlyMap<string, CanvasLook>;
    piles?: readonly CanvasPile[];
  },
): string {
  const { x, y, width, height } = extentOf(layout, extra.piles);
  const specById = new Map(diagram.boxes.map((box) => [box.id, box]));
  const frames = layout.frames
    .map(
      (frame) =>
        `<g><rect x="${frame.x}" y="${frame.y}" width="${frame.width}" height="${frame.height}" rx="8" fill="none" style="stroke:var(--line-1)" stroke-dasharray="4 4"/><text x="${frame.x + 12}" y="${frame.y + 17}" style="font:11px var(--font-mono);fill:var(--fg-3)">${escapeText(frame.title)}</text></g>`,
    )
    .join("");
  const wires = layout.wires
    .map((wire) => {
      const path = `<path d="${wire.path}" fill="none" style="stroke:var(--fg-3)" stroke-width="1.5"${wire.isDashed ? ' stroke-dasharray="5 4"' : ""}${wire.hasArrowhead ? ` marker-end="url(#${extra.markerId})"` : ""}/>`;
      const text = wire.label
        ? `<text x="${wire.labelAt.x}" y="${wire.labelAt.y}" text-anchor="middle" style="font:12.5px var(--font-mono);fill:var(--fg-2);stroke:var(--bg-0);stroke-width:3px;paint-order:stroke">${escapeText(wire.label)}</text>`
        : "";
      return path + text;
    })
    .join("");
  const boxes = layout.boxes
    .map((box) => {
      const spec = specById.get(box.id);
      return spec ? boxSvg(box, spec, extra.looks?.get(box.id)) : "";
    })
    .join("");
  const piles = (extra.piles ?? []).map(pileSvg).join("");
  const arrow = `<defs><marker id="${extra.markerId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" style="fill:var(--fg-3)"/></marker></defs>`;
  const size = width >= extra.maxWidth ? "100%" : String(width);
  // A drawing hidden with display:none cannot lend its marker to another, so each drawing of a pair has its own id.
  return `<svg${extra.attributes} viewBox="${x} ${y} ${width} ${height}" width="${size}" role="img" aria-label="${escapeAttribute(label)}">${arrow}${frames}${wires}${piles}${boxes}</svg>`;
}

/** Whether every box is a step or an aside: the only diagrams that have a top-to-bottom drawing. */
function hasTallDrawing(diagram: Diagram): boolean {
  return diagram.boxes.every((box) => box.place === "step" || box.place === "aside");
}

/**
 * Names a figure's two drawings for the size rule from the figure's own words and data, so
 * two diagrams drawn by separate calls into one card (a merge card's parts) never share one.
 */
function pairOf(label: string, diagram: Diagram): string {
  let hash = 2166136261;
  for (const char of `${label}\n${JSON.stringify(diagram)}`)
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619) >>> 0;
  return hash.toString(36);
}

/**
 * The size rule for a figure's two drawings, written by the host inside the figure: below
 * 0.88 of the wide drawing's width its 12.5 px labels would draw under 11 px, so the tall
 * drawing shows. The inline display:none on the tall drawing keeps a reader without the rule
 * (a mail client, a stripped copy) showing the wide drawing alone.
 */
export function sizeRuleOf(pair: string, wideWidth: number, share = TALL_SHOWS_BELOW): string {
  const below = Math.floor(wideWidth * share * 100) / 100;
  const tall = `svg[data-inf-pair="${pair}"][data-inf-drawing="tall"]`;
  const wide = `svg[data-inf-pair="${pair}"][data-inf-drawing="wide"]`;
  return `${HOST_STYLE_OPENING}@media (max-width:${below}px){${tall}{display:block!important}${wide}{display:none!important}}</style>`;
}

/** An author-written host style would pass isPreviewBody; only the host writes one. */
function authorHostStyleRefusal(body: string): string | null {
  return HOST_STYLE_AUTHORED.test(body)
    ? // i18n-exempt: served to the agent that wrote the diagram, so it stays English
      `A <style ${HOST_STYLE_ATTRIBUTE}> is the app's own: it writes one beside a diagram's two drawings, so leave it out of the body.`
    : null;
}

/**
 * Draws every `<script type="application/json" data-inf-diagram>` block of the body
 * as inline SVG. A block outside a `<figure>` with an `aria-label`, malformed data,
 * or a drawing with a fault refuses with every refusal at once.
 *
 * A diagram whose boxes are all steps or asides and whose wide drawing is past
 * DIAGRAM_TALL_FROM_WIDTH units is also drawn top to bottom, hidden, beside the wide one,
 * with one host-marked style that shows it in a narrow frame. A fault in the wide drawing
 * refuses the card; a fault only in the tall one keeps the wide drawing alone, and a note says why.
 */
export function drawCardDiagrams(body: string): DrawnDiagrams {
  const authored = authorHostStyleRefusal(body);
  if (authored) throw new DiagramRefusedError([authored]);
  if (!body.includes("data-inf-diagram")) return { body, notes: [] };
  const document = parseDocument(body, { withStartIndices: true, withEndIndices: true });
  const blocks: Element[] = [];
  const walk = (node: Element) => {
    if (node.type === "script" && node.attribs !== undefined && "data-inf-diagram" in node.attribs)
      blocks.push(node);
    for (const child of (node.children ?? []) as Element[]) walk(child);
  };
  walk(document as unknown as Element);
  const refusals: string[] = [];
  const notes: string[] = [];
  const drawn: { start: number; end: number; svg: string }[] = [];
  for (const block of blocks) {
    const figure = block.parent;
    if (!figure || figure.name !== "figure" || !figure.attribs?.["aria-label"]?.trim()) {
      refusals.push(
        // i18n-exempt: served to the agent that wrote the diagram, so it stays English
        "A diagram block sits directly inside a <figure> that has an aria-label saying what it shows.",
      );
      continue;
    }
    if (block.attribs?.type !== "application/json") {
      refusals.push(
        // i18n-exempt: served to the agent that wrote the diagram, so it stays English
        'A diagram block is <script type="application/json" data-inf-diagram>, so the app never runs it.',
      );
      continue;
    }
    const label = (figure.attribs["aria-label"] ?? "").trim();
    try {
      const diagram = parsedDiagram(label, textOf(block));
      const wireIds = wireIdsOf(diagram);
      const wideSingle = layoutOf(label, diagram, wireIds, false);
      const wideWidth = extentOf(wideSingle).width;
      const needsTall = wideWidth > DIAGRAM_TALL_FROM_WIDTH && hasTallDrawing(diagram);
      const wideLayout = wideSingle;
      let drawsTall = needsTall;
      let tallLayout: DiagramLayout | null = null;
      let tallReport: DiagramReport | null = null;
      if (needsTall) {
        tallLayout = layoutOf(label, diagram, wireIds, true);
        tallReport = classified(label, diagram, tallLayout, "down", DIAGRAM_TALL_MAX_WIDTH);
      }
      const widthCap = diagram.canvas ? Number.POSITIVE_INFINITY : DIAGRAM_MAX_WIDTH;
      const wideReport = classified(
        label,
        diagram,
        wideLayout,
        drawsTall ? "across" : "single",
        widthCap,
      );
      // A wide drawing that is fine and draws today is never refused for a fault only the tall copy has.
      if (tallReport && tallReport.faults.length > 0 && wideReport.faults.length === 0) {
        drawsTall = false;
        const single = classified(label, diagram, wideLayout, "single", widthCap);
        notes.push(...single.notes);
        notes.push(
          // i18n-exempt: served to the agent that wrote the diagram, so it stays English
          `Diagram "${label}" keeps one drawing: its top-to-bottom drawing would not draw cleanly (${tallReport.faults.join(" ")}), so on a phone this one shows shrunk. Fix that to give it a narrow-card drawing.`,
        );
      } else {
        refusals.push(...wideReport.faults);
        notes.push(...wideReport.notes);
        if (tallReport) {
          refusals.push(...tallReport.faults);
          notes.push(...tallReport.notes);
        }
      }
      if (wideWidth > DIAGRAM_TALL_FROM_WIDTH && !needsTall && !diagram.canvas)
        notes.push(
          // i18n-exempt: served to the agent that wrote the diagram, so it stays English
          `Diagram "${label}" keeps one drawing: only boxes placed "step" or "aside" also draw top to bottom, so on a phone this one shows shrunk. Place every box "step" or "aside" if it should read on a narrow card.`,
        );
      if (block.startIndex == null || block.endIndex == null) continue;
      let svg: string;
      if (drawsTall && tallLayout) {
        const pair = pairOf(label, diagram);
        svg =
          svgOf(label, diagram, wideLayout, {
            // i18n-exempt: markup attributes, never read as words
            attributes: ` data-inf-drawing="wide" data-inf-pair="${pair}"`,
            maxWidth: DIAGRAM_MAX_WIDTH,
            markerId: `diagram-arrow-wide-${pair}`,
          }) +
          svgOf(label, diagram, tallLayout, {
            // i18n-exempt: markup attributes, never read as words
            attributes: ` data-inf-drawing="tall" data-inf-pair="${pair}" style="display:none"`,
            maxWidth: Number.POSITIVE_INFINITY,
            markerId: `diagram-arrow-tall-${pair}`,
          }) +
          sizeRuleOf(pair, wideWidth);
      } else {
        svg = svgOf(label, diagram, wideLayout, {
          attributes: "",
          maxWidth: DIAGRAM_MAX_WIDTH,
          markerId: "diagram-arrow",
        });
      }
      drawn.push({ start: block.startIndex, end: block.endIndex + 1, svg });
    } catch (error) {
      if (error instanceof DiagramRefusedError) refusals.push(...error.refusals);
      else throw error;
    }
  }
  if (refusals.length > 0) throw new DiagramRefusedError(refusals);
  let result = body;
  for (const part of drawn.sort((first, second) => second.start - first.start))
    result = result.slice(0, part.start) + part.svg + result.slice(part.end);
  return { body: result, notes };
}

/**
 * Each box's laid-out height in a canvas diagram, by id. The project canvas reads them to set
 * its rows before it draws, so a layout whose boxes still overlap is no fault here.
 */
export function canvasBoxHeights(label: string, diagram: CardDiagram): Map<string, number> {
  const layout = layoutOf(label, diagram, wireIdsOf(diagram), false);
  return new Map(layout.boxes.map((box) => [box.id, box.height]));
}

/**
 * The project canvas (docs/project-stages.md, "The canvas"): one diagram laid out and drawn
 * alone, with no width cap, since its reader pans and zooms it. A drawing with a fault is
 * refused as a card's is, with every fault at once. `piles` reads the layout for the stacks
 * to draw behind their top cards.
 */
export function drawCanvasDiagram(
  label: string,
  diagram: CardDiagram,
  extras: {
    looks?: ReadonlyMap<string, CanvasLook>;
    piles?: (layout: DiagramLayout) => CanvasPile[];
  } = {},
): DrawnCanvas {
  const wireIds = wireIdsOf(diagram);
  const layout = layoutOf(label, diagram, wireIds, false);
  const report = classified(label, diagram, layout, "single", Number.POSITIVE_INFINITY);
  if (report.faults.length > 0) throw new DiagramRefusedError(report.faults);
  const piles = extras.piles?.(layout) ?? [];
  const svg = svgOf(label, diagram, layout, {
    // i18n-exempt: markup attributes, never read as words
    attributes: ' data-inf-canvas=""',
    maxWidth: Number.POSITIVE_INFINITY,
    markerId: "canvas-arrow",
    ...(extras.looks ? { looks: extras.looks } : {}),
    piles,
  });
  return { svg, layout, extent: extentOf(layout, piles), notes: report.notes };
}
