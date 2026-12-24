import type { HatLine } from "./hatTargets";

/** A place between two characters of a text node, where a selection starts or ends. */
export type Point = { node: Text; offset: number };

/** Whether `a` comes before `b` in the page's own order of nodes, which may differ from reading order. */
export function before(a: Point, b: Point): boolean {
  if (a.node === b.node) return a.offset < b.offset;
  return (a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

/**
 * The characters of one line's text that a selection holds, as spans from
 * one character to another: a piece the page lets no selection hold, such as
 * a thread line's time, splits them.
 */
export type TakenPart = { line: HatLine; spans: [number, number][] };

/**
 * Whether the page lets a selection hold an element's words. `user-select`
 * is not inherited, so an element left at `auto` takes its parent's answer,
 * as Chromium uses it.
 */
function selectable(element: Element, memo: Map<Element, boolean>): boolean {
  const known = memo.get(element);
  if (known !== undefined) return known;
  const style = getComputedStyle(element);
  const value = style.userSelect || style.webkitUserSelect;
  const answer =
    value === "none"
      ? false
      : value !== "auto" ||
        element.parentElement === null ||
        selectable(element.parentElement, memo);
  memo.set(element, answer);
  return answer;
}

/**
 * The part of each line the page's one selection from `from` to `to` holds,
 * in the order the lines come, which is reading order: what a take selects,
 * read line by line. A line with no piece in the page any more holds nothing.
 * A line touched only at an end holds no characters and still counts, as the
 * document's text of a range that ends at a line's start holds that line.
 */
export function takenParts(lines: readonly HatLine[], from: Point, to: Point): TakenPart[] {
  const out: TakenPart[] = [];
  const memo = new Map<Element, boolean>();
  for (const line of lines) {
    const spans: [number, number][] = [];
    // Characters between two held pieces, such as the space joining a row's cells, are held too.
    let joins = false;
    for (const piece of line.segments) {
      if (!piece.node.isConnected) {
        joins = false;
        continue;
      }
      const start =
        piece.node === from.node
          ? Math.max(from.offset, piece.from)
          : before(from, { node: piece.node, offset: 0 })
            ? piece.from
            : null;
      const end =
        piece.node === to.node
          ? Math.min(to.offset, piece.to)
          : before({ node: piece.node, offset: 0 }, to)
            ? piece.to
            : null;
      if (start === null || end === null || start > end) continue;
      if (!selectable(piece.element, memo)) {
        joins = false;
        continue;
      }
      const span: [number, number] = [piece.at + start - piece.from, piece.at + end - piece.from];
      const last = spans[spans.length - 1];
      if (last && joins) last[1] = span[1];
      else spans.push(span);
      joins = true;
    }
    if (spans.length) out.push({ line, spans });
  }
  return out;
}
