import type { PanelProjectCanvas } from "@infinitary/contracts";
import type { BoardLayout, LaidOutElement } from "./stackShapes";
import {
  easedProgress,
  movedBoxesAt,
  STACK_MOTION_MS,
  stackMovesBetween,
} from "./vendor/stack-motion-core";

/**
 * A stack of finished work opening or closing in place on the project canvas
 * (docs/project-stages.md, "Stacks"): Glimmervoid's stack motion says which
 * cards leave their stack or go back to it and from where, and this moves
 * the drawing's own boxes along that path.
 */

function elementsOf(canvas: PanelProjectCanvas): LaidOutElement[] {
  return [
    ...canvas.boxes.map((box) => ({
      kind: "box" as const,
      id: box.id,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
    })),
    ...canvas.frames.flatMap((frame) =>
      frame.stackedBoxCount === undefined
        ? []
        : [
            {
              kind: "frame" as const,
              id: frame.id,
              x: frame.x,
              y: frame.y,
              width: frame.width,
              height: frame.height,
              stackedBoxCount: frame.stackedBoxCount,
            },
          ],
    ),
  ];
}

const boxNode = (svg: SVGSVGElement, id: string) => svg.querySelector(`[data-box="${id}"]`);

/**
 * Plays the cards of each stack that opened or closed between two drawings
 * of one canvas. A card that left the drawing is copied in under the boxes
 * for the way back to its stack, then removed. Nothing moves for a reader
 * who asked for less motion.
 */
export function playStackMotion(
  previous: PanelProjectCanvas,
  next: PanelProjectCanvas,
  previousSvg: SVGSVGElement,
  svg: SVGSVGElement,
): void {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const previousById = new Map(elementsOf(previous).map((element) => [element.id, element]));
  const layout: BoardLayout = { elements: elementsOf(next) };
  const moves = stackMovesBetween(previousById, layout);
  if (moves.length === 0) return;
  const ghosts: Element[] = [];
  const nodes = moves.map((move) => {
    const arriving = boxNode(svg, move.box.id);
    if (arriving) return arriving;
    const leaving = boxNode(previousSvg, move.box.id);
    if (!leaving) return null;
    const ghost = leaving.cloneNode(true) as Element;
    ghost.removeAttribute("data-box");
    ghost.removeAttribute("data-chosen");
    ghost.setAttribute("data-map-ghost", "");
    svg.insertBefore(ghost, svg.querySelector("[data-box]"));
    ghosts.push(ghost);
    return ghost;
  });
  const started = performance.now();
  const frame = (at: number) => {
    const progress = easedProgress(at - started, STACK_MOTION_MS);
    movedBoxesAt(moves, progress).forEach((moved, index) => {
      const move = moves[index];
      if (!move) return;
      nodes[index]?.setAttribute(
        "transform",
        `translate(${moved.x - move.box.x} ${moved.y - move.box.y})`,
      );
    });
    if (progress < 1 && svg.isConnected) {
      requestAnimationFrame(frame);
      return;
    }
    for (const node of nodes) node?.removeAttribute("transform");
    for (const ghost of ghosts) ghost.remove();
  };
  frame(started);
}
