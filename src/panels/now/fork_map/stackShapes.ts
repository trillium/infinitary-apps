/*
 * Third-party material, adapted: the shapes Glimmervoid's stack motion reads, as plain types, with
 * the title height and movedBox of its layout core (https://github.com/johncwaters/glimmervoid,
 * commit 4daa9bdb4, shared/whiteboard-layout-core.ts and shared/contracts/whiteboard-tiles.ts).
 * Only the fields the motion touches are kept, and movedBox moves a box that carries no media.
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

export const FRAME_TITLE_HEIGHT = 26;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LaidOutBox extends Rect {
  kind: "box";
  id: string;
}

export interface LaidOutFrame extends Rect {
  kind: "frame";
  id: string;
  /** How many boxes the frame holds while it is a stack; null while it is open. */
  stackedBoxCount: number | null;
}

export type LaidOutElement = LaidOutBox | LaidOutFrame;

export interface BoardLayout {
  elements: LaidOutElement[];
}

export function movedBox<Moving extends LaidOutBox>(
  box: Moving,
  offsetX: number,
  offsetY: number,
): Moving {
  return { ...box, x: box.x + offsetX, y: box.y + offsetY };
}
