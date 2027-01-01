/*
 * Third-party material, adapted: the placement parts of Glimmervoid's
 * whiteboard-layout-core.ts (https://github.com/johncwaters/glimmervoid, commit 4daa9bdb4,
 * shared/whiteboard-layout-core.ts), with the step band of shared/whiteboard-plan-core.ts in plan.ts.
 * Rewritten here to take plain data instead of a stored board, to budget text in a mono face,
 * to treat frame edges as obstacles and to place a box near another in the same pass.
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

import { FACT_GAP } from "../factGap.ts";
import { planSteps } from "./plan.ts";
import { cellsOfText, cellsThatFit, LINE_CELL_PX, TITLE_CELL_PX } from "./textBudget.ts";
import type {
  LaidOutWire,
  LayoutWarning,
  PlacedBox,
  Rect,
  Side,
  Wire,
  WirePoint,
} from "./types.ts";
import { drained } from "./vendor/generator-steps.ts";
import { forEachSlotTouching, gridOfRects } from "./vendor/spatial-grid-core.ts";
import type { SoftObstacle, WarningList } from "./vendor/whiteboard-route-core.ts";
import {
  cappedWarningLists,
  pairWarningOf,
  rectsOverlap,
  routingWires,
  unionOf,
  warningListOf,
  warningOf,
  wireExtentOf,
} from "./vendor/whiteboard-route-core.ts";
import { touchingPairsWithin } from "./vendor/whiteboard-sweep-core.ts";

const MARGIN = 40;
const DEFAULT_BOX_WIDTH = 220;
const FREE_GAP = 90;
const BOX_GAP = 30;
const WIRE_HEADROOM = 18;
const BOX_PADDING = 12;
const TITLE_LINE_HEIGHT = 20;
const BODY_LINE_HEIGHT = 18;
const STEP_HEADER_HEIGHT = 18;
const FRAME_PADDING = 18;
const FRAME_TITLE_HEIGHT = 26;
const FRAME_EDGE_THICKNESS = 6;
const PLAN_TITLE_HEIGHT = 30;
const PLAN_BAND_GAP = 40;
const OVERLAP_CELL_SIZE = 256;
const SOFT_BREAK_CHARS = "_./:,-";
const DEFAULT_NEAR_GAP = 60;
const FITTED_BOX_WIDTH_STEP = 20;
const TITLE_FIT_WIDTH_MAX = 960;
/** A top-to-bottom drawing is at most 320 units wide; its 12 unit margins leave this for boxes. */
const TALL_CONTENT_WIDTH = 296;
/** Steps share a level's row only when each gets at least this much width. */
const TALL_MIN_SIDE_BY_SIDE_WIDTH = 120;
const TALL_SIDE_GAP = 16;
/** Each side of a top-to-bottom column stays free for wires that go around a box (the router's detours run 14 or 19 units off its edge). */
const TALL_WIRE_LANE = 19;
const TALL_LEVEL_GAP = 60;

type DiagramPlace =
  | { at: WirePoint }
  | { near: { of: string; side: Side; gap?: number } }
  | "aside"
  | "plan";

interface DiagramBox {
  id: string;
  title: string;
  lines?: readonly string[];
  place: DiagramPlace;
  width?: number;
  height?: number;
  order?: number;
}

interface DiagramFrame {
  id: string;
  title: string;
  contains: readonly string[];
}

interface DiagramWire {
  id: string;
  from: string;
  to: string;
  label?: string | null;
  dashed?: boolean;
  flow?: boolean;
  tone?: Wire["tone"];
  width?: Wire["width"];
  arrows?: Wire["arrows"];
  route?: Wire["route"];
  via?: readonly WirePoint[];
  fromSide?: Side | null;
  toSide?: Side | null;
}

interface DiagramInput {
  /** "down" lays the step band top to bottom in at most 320 units; the default draws it left to right. */
  direction?: "across" | "down";
  boxes: readonly DiagramBox[];
  frames?: readonly DiagramFrame[];
  wires?: readonly DiagramWire[];
}

interface LaidOutBox extends PlacedBox {
  kind: "box";
  titleLines: string[];
  bodyLines: string[];
  /** Where the title and lines end; a taller box leaves the rest empty. */
  headerHeight: number;
  /** The step's label in the band, such as "2b", or null for a box outside the band. */
  stepLabel: string | null;
}

interface LaidOutFrame extends Rect {
  kind: "frame";
  id: string;
  title: string;
  titleObstacle: Rect;
}

interface DiagramLayout {
  boxes: LaidOutBox[];
  frames: LaidOutFrame[];
  wires: LaidOutWire[];
  bounds: Rect;
  /** At most twenty, as Glimmervoid lists them, ending in "and N more". */
  warnings: string[];
  /** Every warning, uncapped; a caller that must not miss a fault reads these. */
  allWarnings: LayoutWarning[];
}

/** The diagram's own data cannot be laid out: a duplicate id, a wire to a box that is not there, a frame around nothing, or boxes placed near each other in a circle. */
class DiagramInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DiagramInputError";
  }
}

interface WrappedText {
  lines: string[];
  isCutMidWord: boolean;
}

function codePointsOf(text: string): string[] {
  return [...text];
}

function softBreakLengthOf(characters: readonly string[]): number | null {
  for (let length = characters.length; length >= Math.ceil(characters.length / 2); length -= 1) {
    if (SOFT_BREAK_CHARS.includes(characters[length - 1] ?? "")) return length;
  }
  return null;
}

// The longest run of characters from the start of the word that fits the cells.
function fittingPrefixOf(characters: readonly string[], columns: number): string[] {
  const prefix: string[] = [];
  let cells = 0;
  for (const character of characters) {
    const characterCells = cellsOfText(character);
    if (prefix.length > 0 && cells + characterCells > columns) break;
    prefix.push(character);
    cells += characterCells;
  }
  return prefix;
}

function piecesOfWord(word: string, columns: number): WrappedText {
  const lines: string[] = [];
  let isCutMidWord = false;
  let rest = codePointsOf(word);
  while (cellsOfText(rest.join("")) > columns) {
    const prefix = fittingPrefixOf(rest, columns);
    const softLength = softBreakLengthOf(prefix);
    isCutMidWord ||= softLength === null;
    const cutLength = softLength ?? prefix.length;
    lines.push(rest.slice(0, cutLength).join(""));
    rest = rest.slice(cutLength);
  }
  return { lines: [...lines, rest.join("")], isCutMidWord };
}

function wrappedText(text: string, columns: number): WrappedText {
  const lines: string[] = [];
  let isCutMidWord = false;
  let current = "";
  for (const [, space = "", word = ""] of text.matchAll(/(\s*)(\S+)/g)) {
    const between = space.includes(FACT_GAP) ? FACT_GAP : " ";
    const pieces = piecesOfWord(word, columns);
    isCutMidWord ||= pieces.isCutMidWord;
    for (const piece of pieces.lines) {
      const candidate = current ? `${current}${between}${piece}` : piece;
      if (cellsOfText(candidate) <= columns) {
        current = candidate;
        continue;
      }
      lines.push(current);
      current = piece;
    }
  }
  if (current) lines.push(current);
  return { lines: lines.length > 0 ? lines : [""], isCutMidWord };
}

function titleColumnsAt(boxWidth: number): number {
  return cellsThatFit(boxWidth - BOX_PADDING * 2, TITLE_CELL_PX);
}

function lineColumnsAt(boxWidth: number): number {
  return cellsThatFit(boxWidth - BOX_PADDING * 2, LINE_CELL_PX);
}

function boxWidthOf(box: DiagramBox): number {
  return box.width ?? DEFAULT_BOX_WIDTH;
}

interface BoxText {
  titleLines: string[];
  bodyLines: string[];
  isTitleCutMidWord: boolean;
}

function boxTextAt(box: DiagramBox, boxWidth: number): BoxText {
  const title = wrappedText(box.title, titleColumnsAt(boxWidth));
  const lineColumns = lineColumnsAt(boxWidth);
  return {
    titleLines: title.lines,
    bodyLines: (box.lines ?? []).flatMap((line) => wrappedText(line, lineColumns).lines),
    isTitleCutMidWord: title.isCutMidWord,
  };
}

function boxHeightOf(box: DiagramBox, text: BoxText): { height: number; headerHeight: number } {
  const stepHeader = box.place === "plan" ? STEP_HEADER_HEIGHT : 0;
  const headerHeight =
    BOX_PADDING +
    stepHeader +
    text.titleLines.length * TITLE_LINE_HEIGHT +
    text.bodyLines.length * BODY_LINE_HEIGHT +
    BOX_PADDING;
  return { headerHeight, height: Math.max(headerHeight, box.height ?? 0) };
}

interface SizedBox {
  box: DiagramBox;
  width: number;
  height: number;
  headerHeight: number;
  text: BoxText;
}

function sizedOf(box: DiagramBox, width: number = boxWidthOf(box)): SizedBox {
  const text = boxTextAt(box, width);
  return { box, width, text, ...boxHeightOf(box, text) };
}

function titleCutWarningOf(sized: SizedBox): LayoutWarning | null {
  if (!sized.text.isTitleCutMidWord) return null;
  const { box, width } = sized;
  let fittingWidth: number | null = null;
  for (
    let candidate = width + FITTED_BOX_WIDTH_STEP;
    candidate <= TITLE_FIT_WIDTH_MAX;
    candidate += FITTED_BOX_WIDTH_STEP
  ) {
    if (!boxTextAt(box, candidate).isTitleCutMidWord) {
      fittingWidth = candidate;
      break;
    }
  }
  const cutText = `box ${box.id} title is cut mid-word at width ${width}`;
  // i18n-exempt: warning text is served to the agent that drew the diagram and stays English
  return {
    ...warningOf(fittingWidth === null ? cutText : `${cutText}; set width ${fittingWidth}`, box.id),
    fault: "title-cut",
    ...(fittingWidth === null ? {} : { fitWidth: fittingWidth }),
  };
}

function placedAt(sized: SizedBox, x: number, y: number, stepLabel: string | null): LaidOutBox {
  const { box, width, height, headerHeight, text } = sized;
  return {
    kind: "box",
    id: box.id,
    x,
    y,
    width,
    height,
    headerHeight,
    titleLines: text.titleLines,
    bodyLines: text.bodyLines,
    stepLabel,
  };
}

function nearPosition(
  target: Rect,
  near: { side: Side; gap: number },
  size: { width: number; height: number },
): WirePoint {
  const centeredY = target.y + target.height / 2 - size.height / 2;
  const centeredX = target.x + target.width / 2 - size.width / 2;
  switch (near.side) {
    case "right":
      return { x: target.x + target.width + near.gap, y: centeredY };
    case "left":
      return { x: target.x - size.width - near.gap, y: centeredY };
    case "bottom":
      return { x: centeredX, y: target.y + target.height + near.gap };
    case "top":
      return { x: centeredX, y: target.y - size.height - near.gap };
  }
}

// Array sort is stable, so boxes with no order or the same order keep the order they were written in.
function byOrder(left: SizedBox, right: SizedBox): number {
  return (left.box.order ?? 0) - (right.box.order ?? 0);
}

interface StepBand {
  positionById: Map<string, WirePoint>;
  labelById: Map<string, string>;
  bottom: number;
  /** A top-to-bottom band stacks aside boxes under itself at the left margin instead of to the right. */
  stacksAsidesBelow?: boolean;
}

interface TallLayout {
  sizedById: Map<string, SizedBox>;
  band: StepBand;
}

// Dependency levels run down. A level's steps sit side by side at one shared height when each
// gets TALL_MIN_SIDE_BY_SIDE_WIDTH, else the whole level stacks in order; asides stack below.
// Frames add padding on both sides, so boxes get less room when the diagram has one.
function tallLayoutOf(input: DiagramInput, wires: readonly Wire[]): TallLayout {
  const available =
    TALL_CONTENT_WIDTH - TALL_WIRE_LANE * 2 - (input.frames?.length ? FRAME_PADDING * 2 : 0);
  const columnX = MARGIN + TALL_WIRE_LANE;
  const stepBoxes = input.boxes.filter((box) => box.place === "plan");
  const sizedById = new Map<string, SizedBox>();
  const positionById = new Map<string, WirePoint>();
  const labelById = new Map<string, string>();
  let nextY = MARGIN + PLAN_TITLE_HEIGHT;
  let lowestBottom = MARGIN;
  if (stepBoxes.length > 0) {
    const idsByLevel = new Map<number, string[]>();
    for (const step of planSteps(stepBoxes, wires)) {
      labelById.set(step.boxId, step.label);
      idsByLevel.set(step.level, [...(idsByLevel.get(step.level) ?? []), step.boxId]);
    }
    const boxById = new Map(stepBoxes.map((box) => [box.id, box]));
    for (const level of [...idsByLevel.keys()].sort((left, right) => left - right)) {
      const boxes = (idsByLevel.get(level) ?? []).flatMap((id) => boxById.get(id) ?? []);
      const count = boxes.length;
      const shared = Math.floor((available - (count - 1) * TALL_SIDE_GAP) / count);
      if (count > 1 && shared >= TALL_MIN_SIDE_BY_SIDE_WIDTH) {
        const row = boxes.map((box) => sizedOf(box, shared));
        const height = Math.max(...row.map((sized) => sized.height));
        for (const [index, sized] of row.entries()) {
          const equal = { ...sized, height, box: { ...sized.box, height } };
          sizedById.set(sized.box.id, equal);
          positionById.set(sized.box.id, {
            x: columnX + index * (shared + TALL_SIDE_GAP),
            y: nextY,
          });
        }
        nextY += height;
        lowestBottom = Math.max(lowestBottom, nextY);
        nextY += TALL_LEVEL_GAP;
        continue;
      }
      for (const [index, box] of boxes.entries()) {
        const sized = sizedOf(box, available);
        sizedById.set(box.id, sized);
        positionById.set(box.id, { x: columnX, y: nextY });
        nextY += sized.height;
        lowestBottom = Math.max(lowestBottom, nextY);
        nextY += index === count - 1 ? TALL_LEVEL_GAP : BOX_GAP;
      }
    }
  }
  for (const box of input.boxes) {
    if (sizedById.has(box.id)) continue;
    const own = boxWidthOf(box);
    sizedById.set(box.id, sizedOf(box, Math.min(own, available)));
  }
  return {
    sizedById,
    band: {
      positionById,
      labelById,
      bottom: stepBoxes.length > 0 ? lowestBottom + PLAN_BAND_GAP : MARGIN,
      stacksAsidesBelow: true,
    },
  };
}

function stepBandOf(sizedById: ReadonlyMap<string, SizedBox>, wires: readonly Wire[]): StepBand {
  const stepBoxes = [...sizedById.values()]
    .filter((sized) => sized.box.place === "plan")
    .map((sized) => sized.box);
  const positionById = new Map<string, WirePoint>();
  const labelById = new Map<string, string>();
  if (stepBoxes.length === 0) return { positionById, labelById, bottom: MARGIN };
  const idsByLevel = new Map<number, string[]>();
  for (const step of planSteps(stepBoxes, wires)) {
    labelById.set(step.boxId, step.label);
    idsByLevel.set(step.level, [...(idsByLevel.get(step.level) ?? []), step.boxId]);
  }
  let levelX = MARGIN;
  let lowestBottom = MARGIN;
  for (const level of [...idsByLevel.keys()].sort((left, right) => left - right)) {
    const sizedAtLevel = (idsByLevel.get(level) ?? []).flatMap((id) => sizedById.get(id) ?? []);
    let nextY = MARGIN + PLAN_TITLE_HEIGHT;
    for (const sized of sizedAtLevel) {
      positionById.set(sized.box.id, { x: levelX, y: nextY });
      nextY += sized.height;
      lowestBottom = Math.max(lowestBottom, nextY);
      nextY += BOX_GAP;
    }
    levelX += Math.max(...sizedAtLevel.map((sized) => sized.width)) + FREE_GAP;
  }
  return { positionById, labelById, bottom: lowestBottom + PLAN_BAND_GAP };
}

function rightmostEdgeOf(boxesById: ReadonlyMap<string, LaidOutBox>): number {
  return [...boxesById.values()].reduce(
    (rightmost, box) => Math.max(rightmost, box.x + box.width),
    Number.NEGATIVE_INFINITY,
  );
}

// Places each box beside its target once the target is placed, so a chain of boxes
// near boxes that are near others resolves in any written order. Returns the boxes
// whose targets never got placed; the aside column may place some of those targets.
function placedNear(
  pendingBoxes: readonly SizedBox[],
  boxesById: Map<string, LaidOutBox>,
): SizedBox[] {
  let pending = pendingBoxes;
  while (pending.length > 0) {
    const stillPending: SizedBox[] = [];
    for (const sized of pending) {
      const { place } = sized.box;
      const near = typeof place === "object" && "near" in place ? place.near : null;
      const target = near ? boxesById.get(near.of) : undefined;
      if (!near || !target) {
        stillPending.push(sized);
        continue;
      }
      const position = nearPosition(
        target,
        { side: near.side, gap: near.gap ?? DEFAULT_NEAR_GAP },
        sized,
      );
      boxesById.set(
        sized.box.id,
        placedAt(sized, Math.round(position.x), Math.round(position.y), null),
      );
    }
    if (stillPending.length === pending.length) return stillPending;
    pending = stillPending;
  }
  return [];
}

// The step band first, then boxes at a point (shifted down below the band), then
// boxes near another, then the aside stack to the right of everything, then any box
// near an aside box.
function placedBoxesOf(
  sizedById: ReadonlyMap<string, SizedBox>,
  band: StepBand,
): Map<string, LaidOutBox> {
  const boxesById = new Map<string, LaidOutBox>();
  const pinnedOffsetY = band.bottom - MARGIN;
  const sizedBoxes = [...sizedById.values()].sort(byOrder);
  for (const sized of sizedBoxes) {
    const bandPosition = band.positionById.get(sized.box.id);
    if (bandPosition)
      boxesById.set(
        sized.box.id,
        placedAt(sized, bandPosition.x, bandPosition.y, band.labelById.get(sized.box.id) ?? null),
      );
    if (typeof sized.box.place === "object" && "at" in sized.box.place) {
      boxesById.set(
        sized.box.id,
        placedAt(sized, sized.box.place.at.x, sized.box.place.at.y + pinnedOffsetY, null),
      );
    }
  }
  const stuck = placedNear(
    sizedBoxes.filter((sized) => typeof sized.box.place === "object" && "near" in sized.box.place),
    boxesById,
  );
  const asideBoxes = sizedBoxes.filter((sized) => sized.box.place === "aside");
  const stackX =
    boxesById.size > 0 && !band.stacksAsidesBelow
      ? Math.round(rightmostEdgeOf(boxesById) + FREE_GAP)
      : MARGIN;
  const asideX = band.stacksAsidesBelow ? MARGIN + TALL_WIRE_LANE : stackX;
  let nextY = band.bottom;
  for (const sized of asideBoxes) {
    boxesById.set(sized.box.id, placedAt(sized, asideX, nextY, null));
    nextY += sized.height + BOX_GAP;
  }
  const leftover = placedNear(stuck, boxesById);
  if (leftover.length > 0) {
    throw new DiagramInputError(
      `boxes ${leftover.map((sized) => sized.box.id).join(", ")} are placed near boxes that are never placed, or near each other in a circle`,
    );
  }
  return boxesById;
}

function framedAround(around: Rect): Rect {
  return {
    x: around.x - FRAME_PADDING,
    y: around.y - FRAME_PADDING - FRAME_TITLE_HEIGHT,
    width: around.width + FRAME_PADDING * 2,
    height: around.height + FRAME_PADDING * 2 + FRAME_TITLE_HEIGHT,
  };
}

function frameTitleStripOf(frame: Rect): Rect {
  return { x: frame.x, y: frame.y, width: frame.width, height: FRAME_TITLE_HEIGHT };
}

// The four drawn lines of a frame, each a thin strip centred on the edge.
function frameEdgesOf(frame: Rect): Rect[] {
  const half = FRAME_EDGE_THICKNESS / 2;
  return [
    {
      x: frame.x - half,
      y: frame.y - half,
      width: frame.width + FRAME_EDGE_THICKNESS,
      height: FRAME_EDGE_THICKNESS,
    },
    {
      x: frame.x - half,
      y: frame.y + frame.height - half,
      width: frame.width + FRAME_EDGE_THICKNESS,
      height: FRAME_EDGE_THICKNESS,
    },
    {
      x: frame.x - half,
      y: frame.y - half,
      width: FRAME_EDGE_THICKNESS,
      height: frame.height + FRAME_EDGE_THICKNESS,
    },
    {
      x: frame.x + frame.width - half,
      y: frame.y - half,
      width: FRAME_EDGE_THICKNESS,
      height: frame.height + FRAME_EDGE_THICKNESS,
    },
  ];
}

function laidOutFrameOf(
  frame: DiagramFrame,
  boxesById: ReadonlyMap<string, LaidOutBox>,
  innerWireExtents: readonly Rect[],
): LaidOutFrame | null {
  const aroundBoxes = unionOf(frame.contains.flatMap((id) => boxesById.get(id) ?? []));
  if (!aroundBoxes) return null;
  const aroundBoxesAndWires = unionOf([aroundBoxes, ...innerWireExtents]) ?? aroundBoxes;
  return {
    kind: "frame",
    id: frame.id,
    title: frame.title,
    ...framedAround(aroundBoxesAndWires),
    titleObstacle: frameTitleStripOf(framedAround(aroundBoxes)),
  };
}

function wireExtentsByFrameId(
  frames: readonly DiagramFrame[],
  wires: readonly Wire[],
  laidOutWires: readonly LaidOutWire[],
): Map<string, Rect[]> {
  const wireById = new Map(wires.map((wire) => [wire.id, wire]));
  const extentsByFrameId = new Map<string, Rect[]>();
  for (const laidOut of laidOutWires) {
    const stored = wireById.get(laidOut.id);
    const extent = wireExtentOf(laidOut);
    if (!stored || typeof stored.from !== "string" || typeof stored.to !== "string" || !extent)
      continue;
    for (const frame of frames) {
      if (frame.contains.includes(stored.from) && frame.contains.includes(stored.to))
        extentsByFrameId.set(frame.id, [...(extentsByFrameId.get(frame.id) ?? []), extent]);
    }
  }
  return extentsByFrameId;
}

function boxOverlapWarning(firstBoxId: string, secondBoxId: string): LayoutWarning {
  return { ...pairWarningOf("box", firstBoxId, "overlaps", secondBoxId), fault: "box-overlap" };
}

function coveredTitleWarning(boxId: string, frameId: string): LayoutWarning {
  // i18n-exempt: warning text is served to the agent that drew the diagram and stays English
  return {
    ...warningOf(`box ${boxId} covers the title of frame ${frameId}`, boxId, frameId),
    fault: "title-covered",
  };
}

function overlapWarnings(
  boxesById: ReadonlyMap<string, LaidOutBox>,
  frames: readonly LaidOutFrame[],
  diagramFrames: readonly DiagramFrame[],
): LayoutWarning[] {
  const boxes = [...boxesById.values()];
  const boxOverlaps = touchingPairsWithin(boxes).flatMap(([firstIndex, secondIndex]) => {
    const first = boxes[firstIndex];
    const second = boxes[secondIndex];
    return first && second && rectsOverlap(first, second)
      ? [boxOverlapWarning(first.id, second.id)]
      : [];
  });
  const containedIdsByFrameId = new Map(
    diagramFrames.map((frame) => [frame.id, new Set(frame.contains)]),
  );
  const boxGrid = gridOfRects(boxes, OVERLAP_CELL_SIZE);
  const coveredTitles = frames.flatMap((frame) => {
    const titleStrip = frameTitleStripOf(frame);
    const coveringBoxIndexes: number[] = [];
    forEachSlotTouching(boxGrid, titleStrip, (boxIndex) => {
      const box = boxes[boxIndex];
      if (box && !containedIdsByFrameId.get(frame.id)?.has(box.id) && rectsOverlap(box, titleStrip))
        coveringBoxIndexes.push(boxIndex);
    });
    return coveringBoxIndexes
      .sort((first, second) => first - second)
      .map((boxIndex) => coveredTitleWarning(boxes[boxIndex]?.id ?? "", frame.id));
  });
  return [...boxOverlaps, ...coveredTitles];
}

function wireOf(wire: DiagramWire, pinnedOffsetY: number): Wire {
  return {
    id: wire.id,
    from: wire.from,
    to: wire.to,
    label: wire.label ?? null,
    dashed: wire.dashed ?? false,
    flow: wire.flow ?? false,
    tone: wire.tone ?? "plain",
    width: wire.width ?? "thin",
    arrows: wire.arrows ?? "end",
    route: wire.route ?? "elbow",
    via: (wire.via ?? []).map((corner) => ({ x: corner.x, y: corner.y + pinnedOffsetY })),
    fromSide: wire.fromSide ?? null,
    toSide: wire.toSide ?? null,
  };
}

function checkedInput(input: DiagramInput): void {
  const boxIds = new Set<string>();
  const elementIds = new Set<string>();
  const claim = (kind: string, id: string) => {
    if (elementIds.has(id))
      throw new DiagramInputError(
        `${kind} ${id} reuses an id another box, frame or wire already has`,
      );
    elementIds.add(id);
  };
  for (const box of input.boxes) {
    claim("box", box.id);
    boxIds.add(box.id);
  }
  for (const box of input.boxes) {
    if (typeof box.place === "object" && "near" in box.place && !boxIds.has(box.place.near.of))
      throw new DiagramInputError(
        `box ${box.id} is placed near ${box.place.near.of}, which is not a box`,
      );
  }
  for (const frame of input.frames ?? []) {
    claim("frame", frame.id);
    if (frame.contains.length === 0)
      throw new DiagramInputError(`frame ${frame.id} contains no boxes`);
    const missing = frame.contains.find((id) => !boxIds.has(id));
    if (missing !== undefined)
      throw new DiagramInputError(`frame ${frame.id} contains ${missing}, which is not a box`);
  }
  for (const wire of input.wires ?? []) {
    claim("wire", wire.id);
    const missing = [wire.from, wire.to].find((id) => !boxIds.has(id));
    if (missing !== undefined)
      throw new DiagramInputError(`wire ${wire.id} ends at ${missing}, which is not a box`);
  }
}

function boundsOf(rects: readonly Rect[], wireExtent: Rect | null, boxesTop: number): Rect {
  const around = unionOf([
    ...rects,
    ...(wireExtent ? [wireExtent] : []),
    { x: 0, y: 0, width: MARGIN, height: boxesTop },
  ]);
  if (!around) return { x: 0, y: 0, width: MARGIN * 2, height: MARGIN * 2 };
  return {
    x: Math.min(0, around.x - MARGIN),
    y: Math.min(0, around.y - MARGIN),
    width: around.width + MARGIN * 2,
    height: around.height + MARGIN * 2,
  };
}

function sameRect(first: Rect, second: Rect): boolean {
  return (
    first.x === second.x &&
    first.y === second.y &&
    first.width === second.width &&
    first.height === second.height
  );
}

/**
 * Places, routes and checks a diagram of boxes, frames and wires. Pure: the same
 * input gives the same layout and the same warnings, and nothing here reads a
 * window or a Node API. Throws a DiagramInputError for data that cannot be laid
 * out; every problem a person would see in the drawing is a warning instead.
 */
function layoutDiagram(input: DiagramInput): DiagramLayout {
  checkedInput(input);
  const diagramFrames = input.frames ?? [];
  const unshiftedWires = (input.wires ?? []).map((wire) => wireOf(wire, 0));
  const { sizedById, band } =
    input.direction === "down"
      ? tallLayoutOf(input, unshiftedWires)
      : (() => {
          const sized = new Map(input.boxes.map((box) => [box.id, sizedOf(box)]));
          return { sizedById: sized, band: stepBandOf(sized, unshiftedWires) };
        })();
  const pinnedOffsetY = band.bottom - MARGIN;
  const wires = (input.wires ?? []).map((wire) => wireOf(wire, pinnedOffsetY));
  const boxesById = placedBoxesOf(sizedById, band);
  const contentTop = band.bottom > MARGIN ? band.bottom - WIRE_HEADROOM : Number.NEGATIVE_INFINITY;
  const framesAroundBoxes = diagramFrames.flatMap(
    (frame) => laidOutFrameOf(frame, boxesById, []) ?? [],
  );
  const containedIdsByFrameId = new Map(
    diagramFrames.map((frame) => [frame.id, new Set(frame.contains)]),
  );
  const titleObstacles = framesAroundBoxes.map(
    (frame): SoftObstacle => ({
      ...frame.titleObstacle,
      innerBoxIds: containedIdsByFrameId.get(frame.id) ?? new Set(),
    }),
  );
  const edgeObstaclesOf = (frames: readonly LaidOutFrame[]): SoftObstacle[] =>
    frames.flatMap(frameEdgesOf).map((edge) => ({ ...edge, innerBoxIds: new Set<string>() }));

  const routedAround = (edgeFrames: readonly LaidOutFrame[]) =>
    drained(
      routingWires(
        {
          wires,
          boxesById,
          softObstacles: [...titleObstacles, ...edgeObstaclesOf(edgeFrames)],
          contentTop,
        },
        null,
      ),
    );

  // Frames grow around the wires that stay inside them, so the first routing only
  // knows the edges around the boxes. When a frame did grow, route once more with its
  // grown edges as obstacles. That second routing can move a wire and grow a frame
  // again, so a label can still meet a final edge; the edges drawn are the last ones.
  let routing = routedAround(framesAroundBoxes);
  let frames = framesAround(routing.wires);
  if (frames.some((frame, index) => !sameRect(frame, framesAroundBoxes[index] ?? frame))) {
    routing = routedAround(frames);
    frames = framesAround(routing.wires);
  }
  const boxes = [...boxesById.values()];
  const placementWarnings = [
    ...overlapWarnings(boxesById, frames, diagramFrames),
    ...[...sizedById.values()].flatMap((sized) => titleCutWarningOf(sized) ?? []),
  ];
  const warningLists: WarningList[] = [
    ...routing.collectWarnings(),
    warningListOf(placementWarnings),
  ];
  return {
    boxes,
    frames,
    wires: routing.wires,
    bounds: boundsOf([...frames, ...boxes], routing.extent, band.bottom),
    warnings: cappedWarningLists(warningLists),
    allWarnings: warningLists.flatMap((list) =>
      Array.from({ length: list.count }, (_, index) => list.warningAt(index)),
    ),
  };

  function framesAround(laidOutWires: readonly LaidOutWire[]): LaidOutFrame[] {
    const extents = wireExtentsByFrameId(diagramFrames, wires, laidOutWires);
    return diagramFrames.flatMap(
      (frame) => laidOutFrameOf(frame, boxesById, extents.get(frame.id) ?? []) ?? [],
    );
  }
}

export type {
  DiagramBox,
  DiagramFrame,
  DiagramInput,
  DiagramLayout,
  DiagramPlace,
  DiagramWire,
  LaidOutBox,
  LaidOutFrame,
};
export { DiagramInputError, layoutDiagram };
