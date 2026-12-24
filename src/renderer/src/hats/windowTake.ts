import type { HatLine } from "./hatTargets";

/** A place between two characters of a text node, where a selection starts or ends. */
export type Point = { node: Text; offset: number };

/** Whether `a` comes before `b` in the page's own order of nodes, which may differ from reading order. */
export function before(a: Point, b: Point): boolean {
  if (a.node === b.node) return a.offset < b.offset;
  return (a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

/** The characters `from` to `to` of one line's text that a selection holds. */
export type TakenPart = { line: HatLine; from: number; to: number };

/**
 * The part of each line the page's one selection from `from` to `to` holds,
 * in the order the lines come, which is reading order: what a take selects,
 * read line by line. A line with no piece in the page any more holds nothing.
 * A line touched only at an end holds no characters and still counts, as the
 * document's text of a range that ends at a line's start holds that line.
 */
export function takenParts(lines: readonly HatLine[], from: Point, to: Point): TakenPart[] {
  const out: TakenPart[] = [];
  for (const line of lines) {
    let first = Number.POSITIVE_INFINITY;
    let last = Number.NEGATIVE_INFINITY;
    for (const piece of line.segments) {
      if (!piece.node.isConnected) continue;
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
      first = Math.min(first, piece.at + start - piece.from);
      last = Math.max(last, piece.at + end - piece.from);
    }
    if (first <= last) out.push({ line, from: first, to: last });
  }
  return out;
}
