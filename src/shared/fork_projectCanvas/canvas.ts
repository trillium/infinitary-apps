import {
  type CanvasLook,
  type CardDiagram,
  canvasBoxHeights,
  DiagramRefusedError,
  drawCanvasDiagram,
} from "../cardDiagram";
import * as m from "../i18n/messages.generated";
import { type CanvasFacts, type CanvasPlan, overviewPlan, type PlannedBox } from "./model";
import type { CanvasBox, CanvasFrame, ProjectCanvas } from "./schema";
import { laidOutStackOf, stackedViewOf, wiresEndingAtCards } from "./stacks";

/**
 * A planned canvas laid out and drawn (docs/project-stages.md, "The
 * canvas"): the fork's layout places its boxes, frames and wires, the card
 * diagram's drawer draws them with no width cap, and a drawing with a layout
 * fault is refused with every fault named, never drawn.
 */

export type DrawnPlan = Pick<ProjectCanvas, "svg" | "bounds" | "boxes" | "frames" | "wires">;

/** The diagram a plan draws, as a card's diagram block holds one: finished work behind a stack's top card is left out. */
export function diagramOf(plan: CanvasPlan): { diagram: CardDiagram; visible: PlannedBox[] } {
  const { visibleBoxes, topCardIdByHiddenId } = stackedViewOf(plan.stacks, plan.boxes);
  const shown = new Set(visibleBoxes.map((box) => box.id));
  const drawn = wiresEndingAtCards(
    plan.wires.filter((wire) => wire.drawn),
    topCardIdByHiddenId,
  );
  const frames = plan.frames
    .map((frame) => ({
      id: frame.id,
      title: frame.title,
      contains: frame.contains.filter((id) => shown.has(id)),
    }))
    .filter((frame) => frame.contains.length > 0);
  return {
    visible: visibleBoxes,
    diagram: {
      canvas: true,
      boxes: visibleBoxes.map((box) => ({
        id: box.id,
        title: box.title,
        ...(box.lines.length > 0 ? { lines: box.lines } : {}),
        place: box.place,
        width: box.width,
        ...(box.lit ? { lit: true } : {}),
        ...(box.state ? { state: box.state } : {}),
      })),
      ...(frames.length > 0 ? { frames } : {}),
      ...(drawn.length > 0
        ? {
            wires: drawn.map((wire) => ({
              from: wire.from,
              to: wire.to,
              dashed: true,
              ...(wire.label ? { label: wire.label } : {}),
            })),
          }
        : {}),
    },
  };
}

/** Each box's laid-out height, for a plan whose rows wait on them. */
export function measuredHeights(plan: CanvasPlan): (id: string) => number {
  const heights = canvasBoxHeights(plan.label, diagramOf(plan).diagram);
  return (id) => heights.get(id) ?? 0;
}

/**
 * Lays the plan out and draws it. Throws the drawer's `DiagramRefusedError`
 * when the layout finds a fault, with each fault and its fix in words.
 */
export function drawPlan(plan: CanvasPlan): DrawnPlan {
  const { diagram, visible } = diagramOf(plan);
  const looks = new Map<string, CanvasLook>(visible.map((box) => [box.id, box.look]));
  const planned = new Map(visible.map((box) => [box.id, box]));
  const frameStage = new Map(plan.frames.map((frame) => [frame.id, frame.stage]));
  const stackFrames: CanvasFrame[] = [];
  const { svg, layout, extent } = drawCanvasDiagram(plan.label, diagram, {
    looks,
    piles: (laidOut) => {
      const rects = new Map(laidOut.boxes.map((box) => [box.id, box]));
      return plan.stacks.flatMap((stack) => {
        const frame = laidOutStackOf(stack, rects);
        const top = rects.get(stack.contains[0] ?? "");
        if (!frame || !top) return [];
        stackFrames.push({
          id: stack.id,
          title: stack.title,
          x: frame.x,
          y: frame.y,
          width: frame.width,
          height: frame.height,
          stage: planned.get(top.id)?.stage ?? null,
          stackedBoxCount: frame.stackedBoxCount,
        });
        return [
          {
            id: stack.id,
            title: stack.title,
            x: top.x,
            y: top.y,
            width: top.width,
            height: top.height,
            count: frame.stackedBoxCount,
          },
        ];
      });
    },
  });
  const boxes: CanvasBox[] = layout.boxes.flatMap((box) => {
    const spec = planned.get(box.id);
    if (!spec) return [];
    return [
      {
        id: box.id,
        kind: spec.kind,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        stage: spec.stage,
        ...(spec.project ? { project: spec.project } : {}),
        ...(spec.task ? { task: spec.task } : {}),
        ...(spec.stack ? { stack: spec.stack } : {}),
        text: spec.text,
        says: spec.says,
      },
    ];
  });
  const frames: CanvasFrame[] = [
    ...layout.frames.map((frame) => ({
      id: frame.id,
      title: frame.title,
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
      stage: frameStage.get(frame.id) ?? null,
    })),
    ...stackFrames,
  ];
  const shown = new Set(boxes.map((box) => box.id));
  return {
    svg,
    bounds: extent,
    boxes,
    frames,
    wires: plan.wires
      .filter((wire) => shown.has(wire.from) && shown.has(wire.to))
      .map((wire) => ({ from: wire.from, to: wire.to, drawn: wire.drawn })),
  };
}

/** Every project's canvas, planned: its rows wait on each box's height, which only the layout knows, so a first pass sizes the boxes. */
export function overviewOf(facts: CanvasFacts): CanvasPlan {
  return overviewPlan(facts, measuredHeights(overviewPlan(facts, null)));
}

/** What a read knows of its answer besides the plan it draws. */
export type CanvasAbout = Pick<ProjectCanvas, "at" | "on" | "level" | "finished">;

/** A read's answer with nothing to draw: Project map off, a probe, or a project that is gone. */
export function emptyCanvas(about: CanvasAbout): ProjectCanvas {
  return {
    ...about,
    project: null,
    refused: null,
    svg: "",
    bounds: { x: 0, y: 0, width: 0, height: 0 },
    boxes: [],
    frames: [],
    wires: [],
    stages: [],
    inner: [],
    recheck: null,
  };
}

/** What Find matches behind a stack's top card: the finished work a collapsed stack hides. */
function hiddenIn(plan: CanvasPlan): ProjectCanvas["inner"] {
  return plan.stacks.flatMap((stack) =>
    stack.collapsed
      ? stack.contains.slice(1).flatMap((id) => {
          const box = plan.boxes.find((each) => each.id === id);
          return box ? [{ project: "", box: id, stack: stack.id, text: box.text }] : [];
        })
      : [],
  );
}

/**
 * A read's answer for a plan: its drawing, or, when the layout finds a fault,
 * the fault's words with nothing drawn. `draw` is the shared drawer unless a
 * test names another.
 */
export function canvasAnswer(
  plan: CanvasPlan,
  about: CanvasAbout & Pick<ProjectCanvas, "project" | "recheck">,
  draw: typeof drawPlan = drawPlan,
): ProjectCanvas {
  const answer = { ...emptyCanvas(about), project: about.project, recheck: about.recheck };
  try {
    return {
      ...answer,
      ...draw(plan),
      stages: plan.stages,
      inner: about.level === "project" ? hiddenIn(plan) : plan.inner,
    };
  } catch (error) {
    if (!(error instanceof DiagramRefusedError)) throw error;
    return { ...answer, refused: m.projectMapRefused({ faults: error.refusals.join(" ") }) };
  }
}
