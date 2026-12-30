import type { PanelCanvasBox, PanelProjectCanvas } from "@infinitary/contracts";
import { nextWiredBoxId, presentedBoxIdAfter } from "./vendor/media-walk-core";

/**
 * Which box the arrows choose next on the project canvas
 * (docs/project-stages.md, "Keys"). Glimmervoid's walk follows the wires: a
 * project to its goal, and one stage to the next. Where no wire leads, the
 * nearest box that way is chosen.
 */

export type Arrow = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";

const DIRECTIONS: Record<Arrow, { x: number; y: number }> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

const centre = (box: PanelCanvasBox) => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

/** The nearest box that way: mostly that way first, so a column or a row is walked before a diagonal. */
function nearestToward(
  boxes: readonly PanelCanvasBox[],
  from: PanelCanvasBox,
  direction: { x: number; y: number },
): string | null {
  const start = centre(from);
  let best: { id: string; cost: number } | null = null;
  for (const box of boxes) {
    if (box.id === from.id) continue;
    const to = centre(box);
    const along = (to.x - start.x) * direction.x + (to.y - start.y) * direction.y;
    const across =
      Math.abs((to.x - start.x) * direction.y) + Math.abs((to.y - start.y) * direction.x);
    if (along <= 0 || across > along) continue;
    const cost = along + across * 2;
    if (!best || cost < best.cost) best = { id: box.id, cost };
  }
  return best?.id ?? null;
}

/** A stage's boxes in reading order: its columns left to right, each top to bottom. */
function inStage(canvas: PanelProjectCanvas, stage: string | null): PanelCanvasBox[] {
  return canvas.boxes.filter((box) => box.stage === stage).sort((a, b) => a.x - b.x || a.y - b.y);
}

/** The stage a project's canvas steps to from a chosen box; null at either end. */
export function stageAfter(
  canvas: PanelProjectCanvas,
  chosen: string | null,
  step: 1 | -1,
): PanelProjectCanvas["stages"][number] | null {
  const { stages } = canvas;
  const stage = canvas.boxes.find((box) => box.id === chosen)?.stage;
  const at = stages.findIndex((each) => each.id === stage);
  if (at < 0) return stages.find((each) => each.now) ?? stages[0] ?? null;
  const from = stages[at];
  if (!from) return null;
  const byId = new Map(canvas.boxes.map((box) => [box.id, box]));
  const next = presentedBoxIdAfter(
    from.first,
    step,
    canvas.wires.filter((wire) => !wire.drawn),
    (id) => byId.get(id) ?? null,
  );
  return stages.find((each) => each.first === next) ?? null;
}

/**
 * The box an arrow chooses. On every project's canvas up and down walk the
 * projects row by row, and right and left go along a project's wire to its
 * goal, or else to the nearest box that way. On
 * one project's, up and down walk the chosen stage, and right and left step
 * to the next stage and the one before (`stageAfter`), which the caller shows.
 */
export function chosenAfter(
  canvas: PanelProjectCanvas,
  chosen: string | null,
  arrow: Arrow,
): string | null {
  const byId = new Map(canvas.boxes.map((box) => [box.id, box]));
  const from = chosen ? byId.get(chosen) : undefined;
  if (!from) return firstChoice(canvas);
  const direction = DIRECTIONS[arrow];
  if (canvas.level === "all") {
    if (direction.x !== 0) {
      const wired = nextWiredBoxId(
        from.id,
        direction,
        canvas.wires.filter((wire) => wire.drawn),
        (id) => byId.get(id) ?? null,
      );
      return wired ?? nearestToward(canvas.boxes, from, direction);
    }
    if (from.kind === "stage") return nearestToward(canvas.boxes, from, direction);
    // Up and down walk the rows: every project in turn, whichever column it stands in.
    const rows = canvas.boxes
      .filter((box) => box.kind === from.kind)
      .sort((a, b) => a.y - b.y || a.x - b.x);
    const next = rows[rows.findIndex((box) => box.id === from.id) + direction.y];
    if (next) return next.id;
    // Above the first row is the head of the column it stands in.
    return direction.y < 0
      ? (canvas.boxes.find((box) => box.kind === "stage" && box.x === from.x)?.id ?? null)
      : null;
  }
  if (direction.x !== 0)
    return stageAfter(canvas, from.id, direction.x > 0 ? 1 : -1)?.first ?? null;
  const walk = inStage(canvas, from.stage);
  const at = walk.findIndex((box) => box.id === from.id);
  return walk[at + direction.y]?.id ?? null;
}

/** Where the keys start: Now on a project's canvas, the first project on every project's. */
export function firstChoice(canvas: PanelProjectCanvas): string | null {
  if (canvas.level === "project") {
    return (canvas.boxes.find((box) => box.kind === "now") ?? canvas.boxes[0])?.id ?? null;
  }
  const projects = canvas.boxes
    .filter((box) => box.kind === "project")
    .sort((a, b) => a.y - b.y || a.x - b.x);
  return (projects[0] ?? canvas.boxes[0])?.id ?? null;
}
