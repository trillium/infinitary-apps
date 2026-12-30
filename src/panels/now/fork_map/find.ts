import type { PanelProjectCanvas } from "@infinitary/contracts";

/**
 * Find on the project canvas (docs/project-stages.md, "Find"): one list of
 * matches across both levels, read from every project's canvas, which holds
 * each project's own box and what is inside it. A key, a title, a gate, a
 * state or a goal matches as typed, whatever its case.
 */

export type FindMatch = {
  /** The project it is inside; null for a box of every project's canvas. */
  project: string | null;
  box: string;
  /** The stack that holds it while finished work is stacked. */
  stack?: string;
};

export function findMatches(overview: PanelProjectCanvas | null, query: string): FindMatch[] {
  const words = query.trim().toLowerCase();
  if (!words || !overview) return [];
  const has = (text: string) => text.toLowerCase().includes(words);
  return [
    ...overview.boxes.filter((box) => has(box.text)).map((box) => ({ project: null, box: box.id })),
    ...overview.inner
      .filter((inner) => has(inner.text))
      .map((inner) => ({
        project: inner.project,
        box: inner.box,
        ...(inner.stack ? { stack: inner.stack } : {}),
      })),
  ];
}

/** The project whose level a canvas draws; null for every project's. */
export const levelOf = (canvas: PanelProjectCanvas): string | null =>
  canvas.level === "project" ? (canvas.project?.id ?? null) : null;

/**
 * The box that shows a match on a canvas: itself, the top card of the stack
 * that hides it, or on every project's canvas the box of the project it is
 * inside. Null when the canvas shows nothing of it.
 */
export function shownBoxOf(match: FindMatch, canvas: PanelProjectCanvas): string | null {
  const level = levelOf(canvas);
  if (level === null) {
    if (match.project === null) return match.box;
    return (
      canvas.boxes.find((box) => box.kind === "project" && box.project === match.project)?.id ??
      null
    );
  }
  if (match.project !== level) return null;
  if (canvas.boxes.some((box) => box.id === match.box)) return match.box;
  return match.stack ? (canvas.boxes.find((box) => box.stack === match.stack)?.id ?? null) : null;
}

/** Whether a match is one of the level a canvas draws, not of another level. */
export const isHere = (match: FindMatch, canvas: PanelProjectCanvas): boolean =>
  match.project === levelOf(canvas);

export type FindMarks = {
  /** The boxes drawn as matches. */
  found: Set<string>;
  /** On every project's canvas: how many matches each project's box holds inside. */
  inside: Map<string, number>;
  /** The top cards of stacks that hide a match. */
  hidden: Set<string>;
};

/** How a canvas marks the matches: found boxes, and what its boxes hold inside. */
export function marksOf(matches: readonly FindMatch[], canvas: PanelProjectCanvas): FindMarks {
  const marks: FindMarks = { found: new Set(), inside: new Map(), hidden: new Set() };
  for (const match of matches) {
    const shown = shownBoxOf(match, canvas);
    if (shown === null) continue;
    if (!isHere(match, canvas)) {
      marks.inside.set(shown, (marks.inside.get(shown) ?? 0) + 1);
      continue;
    }
    marks.found.add(shown);
    if (shown !== match.box) marks.hidden.add(shown);
  }
  return marks;
}
