/*
 * Third-party material, adapted: the stacks of Glimmervoid's whiteboard-layout-core.ts
 * (https://github.com/johncwaters/glimmervoid, commit 4daa9bdb4, shared/whiteboard-layout-core.ts:
 * laidOutStackOf, stackedViewOf, wireEndingAtCard, wiresEndingAtCards and framedAround).
 * Rewritten here to read the canvas's plain stacks and boxes instead of a stored board's frames:
 * a collapsed stack shows its first box as the top card, hides the rest, and takes the top
 * card's place with a title strip above it and the spread of the cards behind it.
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

const FRAME_PADDING = 18;
const FRAME_TITLE_HEIGHT = 26;
const STACK_SPREAD = 6;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Stack {
  id: string;
  contains: readonly string[];
  collapsed: boolean;
}

interface StackFrame extends Rect {
  id: string;
  stackedBoxCount: number | null;
}

interface StackedView<Box> {
  visibleBoxes: Box[];
  topCardIdByHiddenId: Map<string, string>;
}

function stackedViewOf<Box extends { id: string }>(
  stacks: readonly Stack[],
  boxes: readonly Box[],
): StackedView<Box> {
  const topCardIdByHiddenId = new Map<string, string>();
  for (const stack of stacks) {
    const topCardId = stack.collapsed ? stack.contains[0] : undefined;
    if (topCardId === undefined) continue;
    for (const hiddenId of stack.contains.slice(1)) topCardIdByHiddenId.set(hiddenId, topCardId);
  }
  if (topCardIdByHiddenId.size === 0) return { visibleBoxes: [...boxes], topCardIdByHiddenId };
  return {
    visibleBoxes: boxes.filter((box) => !topCardIdByHiddenId.has(box.id)),
    topCardIdByHiddenId,
  };
}

function wireEndingAtCard<Wire extends { from: string; to: string }>(
  wire: Wire,
  cardIdOf: (boxId: string) => string,
): Wire | null {
  const from = cardIdOf(wire.from);
  const to = cardIdOf(wire.to);
  if (from === to) return null;
  if (from === wire.from && to === wire.to) return wire;
  return { ...wire, from, to };
}

function wiresEndingAtCards<Wire extends { from: string; to: string }>(
  wires: readonly Wire[],
  topCardIdByHiddenId: ReadonlyMap<string, string>,
): Wire[] {
  if (topCardIdByHiddenId.size === 0) return [...wires];
  const cardIdOf = (boxId: string) => topCardIdByHiddenId.get(boxId) ?? boxId;
  return wires.flatMap((wire) => wireEndingAtCard(wire, cardIdOf) ?? []);
}

function framedAround(around: Rect): Rect {
  return {
    x: around.x - FRAME_PADDING,
    y: around.y - FRAME_PADDING - FRAME_TITLE_HEIGHT,
    width: around.width + FRAME_PADDING * 2,
    height: around.height + FRAME_PADDING * 2 + FRAME_TITLE_HEIGHT,
  };
}

function unionOf(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  return {
    x: left,
    y: top,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) - left,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - top,
  };
}

/** A stack's frame: its top card's place while collapsed, the frame around its cards while open. */
function laidOutStackOf(stack: Stack, boxesById: ReadonlyMap<string, Rect>): StackFrame | null {
  if (!stack.collapsed) {
    const around = unionOf(stack.contains.flatMap((id) => boxesById.get(id) ?? []));
    return around ? { id: stack.id, stackedBoxCount: null, ...framedAround(around) } : null;
  }
  const topCardId = stack.contains[0];
  const topCard = topCardId === undefined ? undefined : boxesById.get(topCardId);
  if (!topCard) return null;
  return {
    id: stack.id,
    stackedBoxCount: stack.contains.length,
    x: topCard.x,
    y: topCard.y - FRAME_TITLE_HEIGHT,
    width: topCard.width + STACK_SPREAD * 2,
    height: topCard.height + FRAME_TITLE_HEIGHT + STACK_SPREAD * 2,
  };
}

export type { Stack, StackFrame };
export { FRAME_TITLE_HEIGHT, laidOutStackOf, STACK_SPREAD, stackedViewOf, wiresEndingAtCards };
