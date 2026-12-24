import { isCodeLanguage } from "@shared/codeLanguages";
import type { EmptyBoxMode } from "@shared/hats";
import { controllerOf } from "../plugins/frames/frameFocus";
import { type FramedHat, type PlacedHat, placedHat } from "./hatAllocator";
import { hatPinner } from "./hatsFollow";
import { type HatLine, shownBox } from "./hatTargets";

/**
 * Hats inside the pages of cards and panels (docs/hats.md,
 * "Cards and panels"). A page is another document, so its own bridge
 * reads its lines inside the part of the frame that shows (`hats-read`), the
 * window allocates hats over them with the window's own lines, and the page
 * measures where each hat's character is (`hats-place`). The window draws
 * every hat.
 */

const owners = new WeakMap<HTMLIFrameElement, Map<string, object>>();
/** More owners than a frame's page can hold at once: a page that churns them starts over. */
const OWNER_CAP = 20_000;

function ownerOf(frame: HTMLIFrameElement, key: string): object {
  let keys = owners.get(frame);
  if (!keys || keys.size > OWNER_CAP) {
    keys = new Map();
    owners.set(frame, keys);
  }
  let owner = keys.get(key);
  if (!owner) {
    owner = {};
    keys.set(key, owner);
  }
  return owner;
}

/** A frame's scale in the window: its drawn width over its layout width. */
function scaleOf(frame: HTMLIFrameElement, rect: DOMRect): number {
  return frame.clientWidth > 0 ? rect.width / frame.clientWidth : 0;
}

function framesWithBridge(): HTMLIFrameElement[] {
  return [...document.querySelectorAll("iframe")].filter((frame) => controllerOf(frame) !== null);
}

/** Whether any frame of the window has a bridge to read hats from. */
export function hasFramePages(): boolean {
  return framesWithBridge().length > 0;
}

/** Whether a line's page still has a bridge, so a closed card's lines and hats are let go. */
export function pageIsLive(line: HatLine): boolean {
  return (
    !line.inFrame || (line.inFrame.frame.isConnected && controllerOf(line.inFrame.frame) !== null)
  );
}

/**
 * The lines of every frame that shows, in the window's own pixels, each page
 * spaced by `leading` first: Line height for hats' spacing, or null for the
 * page's own (docs/hats.md).
 */
export async function readFrameLines(
  leading: number | null,
  noHint: EmptyBoxMode = "name",
): Promise<HatLine[]> {
  const frames = framesWithBridge();
  const reads = await Promise.all(frames.map((frame) => readOne(frame, leading, noHint)));
  return reads.flat();
}

/** Gives every page its own spacing back when no read follows: hats hidden or Cursorless off. */
export function unspaceFramePages(): void {
  for (const frame of framesWithBridge()) controllerOf(frame)?.hatsSpace(null);
}

async function readOne(
  frame: HTMLIFrameElement,
  leading: number | null,
  noHint: EmptyBoxMode,
): Promise<HatLine[]> {
  const controller = controllerOf(frame);
  const shown = shownBox(frame);
  const rect = frame.getBoundingClientRect();
  const scale = scaleOf(frame, rect);
  if (!controller || !shown || scale <= 0) return [];
  const read = await controller.hatsRead(
    {
      left: (shown.left - rect.left) / scale,
      top: (shown.top - rect.top) / scale,
      right: (shown.right - rect.left) / scale,
      bottom: (shown.bottom - rect.top) / scale,
    },
    leading,
    noHint,
  );
  if (!read) return [];
  const values = new Map(read.values);
  const lines: HatLine[] = [];
  read.lines.forEach((line, index) => {
    const top = rect.top + line.top * scale;
    const left = rect.left + line.left * scale;
    // A line under another layer, such as command search, wears no hat.
    if (document.elementFromPoint(left, top + (line.font * scale) / 2) !== frame) return;
    lines.push({
      text: line.text,
      code:
        line.code && isCodeLanguage(line.code[1])
          ? { block: ownerOf(frame, `c${line.code[0]}`), language: line.code[1] }
          : null,
      owner: ownerOf(frame, line.field ? `f${line.owner}` : `e${line.owner}:${line.base}`),
      ownerText: line.field ? (values.get(line.owner) ?? line.text) : line.text,
      ownerBase: line.field ? line.base : 0,
      segments: [],
      field: null,
      inFrame: {
        frame,
        seq: read.seq,
        index,
        scale,
        writable: line.field,
        ...(read.cursor?.[0] === index
          ? { cursor: Math.min(read.cursor[1], line.text.length) }
          : {}),
      },
      fontPx: line.font * scale,
      shown: { from: line.from, to: line.to },
      top,
      left,
      ...(line.empty
        ? {
            empty: {
              kind: line.empty,
              secret: line.secret === true,
              width: (line.room ?? 0) * scale,
              height: (line.tall ?? line.font) * scale,
            },
          }
        : {}),
    });
  });
  return lines;
}

/** Asks each page where its hats sit and puts them in the window's pixels. */
export async function placeFramedHats(framed: FramedHat[]): Promise<PlacedHat[]> {
  const asks = new Map<HTMLIFrameElement, { seq: number; hats: FramedHat[] }>();
  for (const one of framed) {
    const where = one.line.inFrame;
    if (!where) continue;
    const ask = asks.get(where.frame) ?? { seq: where.seq, hats: [] };
    ask.hats.push(one);
    asks.set(where.frame, ask);
  }
  const placed = await Promise.all(
    [...asks].map(async ([frame, ask]) => {
      const points = await controllerOf(frame)?.hatsPlace(
        ask.seq,
        ask.hats.map(({ hat, line }) => [line.inFrame?.index ?? 0, hat.hatRange.start.character]),
      );
      const rect = frame.getBoundingClientRect();
      // A point from the page is only a claim: a hat is drawn only where the frame shows, whatever the page answers.
      const shown = shownBox(frame);
      const pin = hatPinner();
      const out: PlacedHat[] = [];
      ask.hats.forEach(({ hat, line }, at) => {
        const point = points?.[at];
        if (!point || !line.inFrame || !shown) return;
        const x = rect.left + point[0] * line.inFrame.scale;
        const y = rect.top + point[1] * line.inFrame.scale;
        if (x < shown.left || x > shown.right || y < shown.top - line.fontPx || y > shown.bottom)
          return;
        const placed = placedHat(hat, line, x, y, line.fontPx);
        // The frame's box as the points were placed against it: the window's scrolls move the frame, and its hats with it.
        pin(placed, frame, { box: rect });
        out.push(placed);
      });
      return out;
    }),
  );
  return placed.flat();
}
