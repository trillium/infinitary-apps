/*
 * Third-party material, adapted: the placement and plan parts of Glimmervoid's
 * whiteboard-layout-core.ts and whiteboard-plan-core.ts (https://github.com/johncwaters/glimmervoid,
 * commit 4daa9bdb4, src/shared/). Rewritten here to take plain data instead of a
 * stored board, to budget text in a mono face, to place a box near another, and
 * to treat frame edges as obstacles.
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

import type { Wire } from "./types.ts";

interface StepInput {
  id: string;
}

interface PlannedStep {
  boxId: string;
  level: number;
  label: string;
}

const LETTERS_IN_ALPHABET = 26;
const FIRST_LETTER_CODE = 97;

function letterFor(index: number): string {
  const letter = String.fromCharCode(FIRST_LETTER_CODE + (index % LETTERS_IN_ALPHABET));
  const round = Math.floor(index / LETTERS_IN_ALPHABET);
  return round === 0 ? letter : `${letter}${round + 1}`;
}

// A wire from A to B between two steps says B comes after A.
function afterIdsOf(steps: readonly StepInput[], wires: readonly Wire[]): Map<string, string[]> {
  const stepIds = new Set(steps.map((step) => step.id));
  const afterIdsByStepId = new Map<string, string[]>();
  for (const wire of wires) {
    if (typeof wire.from !== "string" || typeof wire.to !== "string") continue;
    if (wire.from === wire.to || !stepIds.has(wire.from) || !stepIds.has(wire.to)) continue;
    afterIdsByStepId.set(wire.to, [...(afterIdsByStepId.get(wire.to) ?? []), wire.from]);
  }
  return afterIdsByStepId;
}

function levelsOf(
  stepIds: readonly string[],
  afterIdsByStepId: ReadonlyMap<string, readonly string[]>,
): Map<string, number> {
  const levelById = new Map<string, number>();
  const visiting = new Set<string>();
  function levelOf(stepId: string): number {
    const known = levelById.get(stepId);
    if (known !== undefined) return known;
    if (visiting.has(stepId)) return 0;
    visiting.add(stepId);
    const level = 1 + Math.max(0, ...(afterIdsByStepId.get(stepId) ?? []).map(levelOf));
    visiting.delete(stepId);
    levelById.set(stepId, level);
    return level;
  }
  for (const stepId of stepIds) levelOf(stepId);
  return levelById;
}

function barycenterOf(
  stepId: string,
  afterIdsByStepId: ReadonlyMap<string, readonly string[]>,
  rowById: ReadonlyMap<string, number>,
): number {
  const afterRows = (afterIdsByStepId.get(stepId) ?? []).flatMap(
    (afterId) => rowById.get(afterId) ?? [],
  );
  if (afterRows.length === 0) return Number.MAX_VALUE;
  return afterRows.reduce((sum, row) => sum + row, 0) / afterRows.length;
}

function inBarycenterOrder<Step extends { id: string; title: string }>(
  stepsAtLevel: Step[],
  afterIdsByStepId: ReadonlyMap<string, readonly string[]>,
  rowById: ReadonlyMap<string, number>,
): Step[] {
  const barycenterById = new Map(
    stepsAtLevel.map((step) => [step.id, barycenterOf(step.id, afterIdsByStepId, rowById)]),
  );
  const barycenterOfStep = (step: Step) => barycenterById.get(step.id) ?? Number.MAX_VALUE;
  return stepsAtLevel.sort(
    (left, right) =>
      barycenterOfStep(left) - barycenterOfStep(right) ||
      left.title.localeCompare(right.title) ||
      left.id.localeCompare(right.id),
  );
}

// Steps by dependency level, left to right, each level's rows ordered by the
// average row of what they follow so wires between levels stay short.
function planSteps<Step extends { id: string; title: string }>(
  steps: readonly Step[],
  wires: readonly Wire[],
): PlannedStep[] {
  const afterIdsByStepId = afterIdsOf(steps, wires);
  const levelById = levelsOf(
    steps.map((step) => step.id),
    afterIdsByStepId,
  );
  const stepsByLevel = new Map<number, Step[]>();
  for (const step of steps) {
    const level = levelById.get(step.id) ?? 1;
    stepsByLevel.set(level, [...(stepsByLevel.get(level) ?? []), step]);
  }
  const rowById = new Map<string, number>();
  const planned: PlannedStep[] = [];
  for (const level of [...stepsByLevel.keys()].sort((left, right) => left - right)) {
    const stepsAtLevel = inBarycenterOrder(
      stepsByLevel.get(level) ?? [],
      afterIdsByStepId,
      rowById,
    );
    for (const [index, step] of stepsAtLevel.entries()) {
      rowById.set(step.id, index);
      planned.push({
        boxId: step.id,
        level,
        label: stepsAtLevel.length === 1 ? String(level) : `${level}${letterFor(index)}`,
      });
    }
  }
  return planned;
}

export type { PlannedStep };
export { planSteps };
