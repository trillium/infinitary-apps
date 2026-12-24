import { HAT_DEFAULT_SHAPE, type HatsSettings, hatBox, parseHatStyle } from "@shared/hats";
import type { PlacedHat } from "./hatAllocator";
import type { HatLine } from "./hatTargets";
import { elementOf } from "./paneSwap";

/** A rectangle in the window's pixels. */
export type Box = { left: number; top: number; right: number; bottom: number };

/** A line's text box, and the floating layer the line is drawn in (null for the page's own flow). */
export type TextBox = { line: HatLine | null; box: Box; layer: Element | null };

/**
 * The closest fixed-position ancestor of a line: a popover or a card floats over
 * the lines beneath it, so a hat over a floating layer's text is not over the line
 * above in its own flow, and a hat in one layer is checked against that layer's text only.
 */
function layerOf(line: HatLine): Element | null {
  for (let at = elementOf(line); at; at = at.parentElement)
    if (getComputedStyle(at).position === "fixed") return at;
  return null;
}

/** The room around a hat, its one-pixel ring and the antialiasing past it, that another hat or a line of text must stay clear of. */
const RING = 1;
/**
 * A card's or panel's page reports only the box of a line's first letter, so
 * its line is taken as this many ems tall and each shown character this many ems wide.
 */
const PAGE_LINE_HEIGHT = 1.25;
const PAGE_CHAR_WIDTH = 0.6;

/** The box a hat is drawn in, as the overlay draws it. */
export function drawnBox(hat: PlacedHat, settings: HatsSettings): Box {
  const shape = parseHatStyle(hat.style)?.shape ?? HAT_DEFAULT_SHAPE;
  const box = hatBox(hat.fontPx, settings, shape !== HAT_DEFAULT_SHAPE, hat.x, hat.y);
  return {
    left: box.left,
    top: box.top,
    right: box.left + box.width,
    bottom: box.top + box.height,
  };
}

/**
 * The boxes of the text of the lines, which a hat must not cover: a window
 * line's text as measured, one box for each visual line of a paragraph that
 * wraps, and a page's line as estimated.
 */
export function lineBoxes(lines: readonly HatLine[]): TextBox[] {
  const range = document.createRange();
  const boxes: TextBox[] = [];
  for (const line of lines) {
    const layer = layerOf(line);
    if (line.inFrame || line.segments.length === 0) {
      const chars = line.shown ? line.shown.to - line.shown.from : line.text.length;
      boxes.push({
        line,
        layer,
        box: {
          left: line.left,
          top: line.top,
          right: line.left + chars * PAGE_CHAR_WIDTH * line.fontPx,
          bottom: line.top + PAGE_LINE_HEIGHT * line.fontPx,
        },
      });
      continue;
    }
    for (const piece of line.segments) {
      range.setStart(piece.node, piece.from);
      range.setEnd(piece.node, piece.to);
      for (const rect of range.getClientRects()) {
        if (rect.width === 0 && rect.height === 0) continue;
        // A window line's own text sits below its hat, so a hat is checked against all of it: the visual line above it in the same paragraph included.
        boxes.push({
          line: null,
          layer,
          box: {
            left: rect.left,
            top: rect.top + line.yShift,
            right: rect.right,
            bottom: rect.bottom + line.yShift,
          },
        });
      }
    }
  }
  return boxes;
}

function overlap(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function grown(box: Box): Box {
  return {
    left: box.left - RING,
    top: box.top - RING,
    right: box.right + RING,
    bottom: box.bottom + RING,
  };
}

/**
 * The text box that is the word's own line, which a hat may touch: a page's
 * line by identity, a window's by holding the point just below the hat's
 * anchor. Tight lines make the boxes of two visual lines overlap, so the one
 * that starts lowest is the word's own and the line above stays other text.
 */
function ownText(hat: PlacedHat, text: readonly TextBox[]): TextBox | undefined {
  const y = hat.y + 1;
  let own: TextBox | undefined;
  for (const entry of text) {
    if (entry.line !== null && entry.line === hat.line) return entry;
    const { box } = entry;
    const holds = hat.x >= box.left && hat.x <= box.right && y >= box.top && y <= box.bottom;
    if (holds && (own === undefined || box.top > own.box.top)) own = entry;
  }
  return own;
}

/**
 * The hats that are drawn whole: a hat covering another hat, a line of text in
 * its own layer (its closest fixed-position ancestor) other than its own word's
 * line, or reaching past the window's edge goes bare
 * (docs/hats.md, "Pane shapes"). Earlier hats keep their place over later ones.
 * The ids of the hats that go bare come back with the hats that stay.
 */
export function fitHats(
  hats: readonly PlacedHat[],
  settings: HatsSettings,
  view: { width: number; height: number },
  text: readonly TextBox[],
): { kept: PlacedHat[]; bare: Set<string> } {
  const kept: PlacedHat[] = [];
  const bare = new Set<string>();
  const taken: Box[] = [];
  for (const hat of hats) {
    const box = grown(drawnBox(hat, settings));
    const outside =
      box.left < 0 || box.top < 0 || box.right > view.width || box.bottom > view.height;
    const own = ownText(hat, text);
    const layer = hat.line ? layerOf(hat.line) : (own?.layer ?? null);
    const covers =
      taken.some((other) => overlap(box, other)) ||
      text.some((entry) => entry !== own && entry.layer === layer && overlap(box, entry.box));
    if (outside || covers) {
      bare.add(hat.id);
      continue;
    }
    taken.push(box);
    kept.push(hat);
  }
  return { kept, bare };
}
