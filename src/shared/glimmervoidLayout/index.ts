// Glimmervoid's diagram placement and wire router, as one pure module. It reads
// no window or Node API, so the app, a card part or a test can run it.

export type {
  DiagramBox,
  DiagramFrame,
  DiagramInput,
  DiagramLayout,
  DiagramPlace,
  DiagramWire,
  LaidOutBox,
  LaidOutFrame,
} from "./layout.ts";
export { DiagramInputError, layoutDiagram } from "./layout.ts";
export { cellsOfText, lineWidthOf, titleWidthOf } from "./textBudget.ts";
export type { LaidOutWire, LayoutFault, LayoutWarning, Rect, Side } from "./types.ts";
export { WHITEBOARD_LIMITS } from "./types.ts";
