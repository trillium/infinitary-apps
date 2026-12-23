import {
  HAT_DEFAULT_SHAPE,
  HAT_SHAPES,
  type HatShape,
  type HatsSettings,
  hatStyleMap,
  parseHatStyle,
} from "./hats";

/**
 * Pane selection by hat shape (docs/hats.md, "Pane shapes"). Each paired side
 * panel's words wear hats of one shape; every other word wears plain hats.
 * Saying a pane's shape alone swaps the plain style between the card area and
 * that pane. The window's words fall into groups, a paired pane or the rest
 * (null), and the shapes the groups wear are always a permutation of the plain
 * shape and the pane shapes, so a swap renames hat styles with no clash.
 */
export const PANE_SHAPES = [
  { pane: "activity", shape: "fox" },
  { pane: "automation", shape: "curve" },
  // The captain's own panel: the id is the one its folder gives, not an app panel's.
  { pane: "inference-use", shape: "bolt" },
] as const satisfies readonly { pane: string; shape: Exclude<HatShape, "default"> }[];

/** The command client request Talon's file sends with the shape said (docs/talon-door.md). */
export const PANE_SWAP_REQUEST = "infinitary.swapPaneHats";

export type PaneId = (typeof PANE_SHAPES)[number]["pane"];
/** The pane a word is in, or null for the card area and everything else. */
export type PaneGroup = PaneId | null;

export function paneShapeOf(pane: PaneId): Exclude<HatShape, "default"> {
  const found = PANE_SHAPES.find((entry) => entry.pane === pane);
  if (!found) throw new Error(`no pane ${pane}`);
  return found.shape;
}

export function isPaneId(id: string | null | undefined): id is PaneId {
  return PANE_SHAPES.some((entry) => entry.pane === id);
}

/** The pane a spoken shape names, or null when no pane wears that shape. */
export function paneOfShape(shape: string): PaneId | null {
  return PANE_SHAPES.find((entry) => entry.shape === shape)?.pane ?? null;
}

/** The shape a group's words wear while `holder` is the pane holding the plain style (null: the card area holds it). */
export function groupShape(group: PaneGroup, holder: PaneGroup): HatShape {
  if (group === holder) return HAT_DEFAULT_SHAPE;
  return paneShapeOf(group ?? (holder as PaneId));
}

/** Saying a pane's shape: that pane holds the plain style, or gives it back to the card area when it already did. */
export function holderAfterSwap(holder: PaneGroup, pane: PaneId): PaneGroup {
  return holder === pane ? null : pane;
}

/** A style with its shape changed to `shape`, its colour kept, so each word keeps its letter and colour through a swap. */
export function restyle(style: string, shape: HatShape): string {
  const parsed = parseHatStyle(style);
  if (!parsed) return style;
  return shape === HAT_DEFAULT_SHAPE ? parsed.color : `${parsed.color}-${shape}`;
}

/** Whether a group's word may wear a style: only its own shape, any enabled colour. */
export function styleFitsGroup(style: string, group: PaneGroup, holder: PaneGroup): boolean {
  return parseHatStyle(style)?.shape === groupShape(group, holder);
}

/** The style map of a window whose panes wear shapes: the enabled colours, with the plain shape and each pane's. */
export function paneStyleMap(settings: HatsSettings): ReturnType<typeof hatStyleMap> {
  const shapes = { ...settings.shapes };
  for (const shape of HAT_SHAPES)
    if (shape !== HAT_DEFAULT_SHAPE) shapes[shape] = PANE_SHAPES.some((p) => p.shape === shape);
  return hatStyleMap({ ...settings, shapes });
}
