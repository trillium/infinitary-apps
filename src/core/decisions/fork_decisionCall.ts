import type { DecisionCaller, DecisionQuestion, DecisionState } from "@shared/decisions";
import type { DecisionModel, DecisionModelsOptions, DecisionRun } from "./decisionModel";

/**
 * One model call a `DecisionModels.decide()` started, as the Jev capture
 * (Beadhive `bhfork-1zf`, piece 1) records it. `decision` is one id per
 * `decide()` call, shared by the native call and the adapter's fallback for
 * it; `fallbackFor` names the native model id the fallback call answers for,
 * and appears on the fallback call only. `at` is when this model call
 * started and `ms` how long it took, both from the service's `now`.
 */
export type DecisionCall = {
  decision: string;
  fallbackFor?: string;
  at: number;
  ms: number;
  model: { id: string; native: boolean; pick?: string };
  caller: DecisionCaller;
  state: DecisionState;
  questions: Record<string, DecisionQuestion>;
  run: DecisionRun;
};

/** The decision a `run()` belongs to, keyed by the questions object it was given. */
type DecisionCaptureMeta = { decision: string; fallbackFor?: string; at: number };

// Keyed by the questions object, not held on the service: two `decide()`
// calls can be in flight at once, and each run must report its own decision.
// Weak, so an entry goes with the questions object the caller drops.
const decisionCaptures = new WeakMap<Record<string, DecisionQuestion>, DecisionCaptureMeta>();

let nextDecisionNumber = 0;

const isEntryList = (
  input: Record<string, DecisionQuestion> | readonly [string, DecisionQuestion][],
): input is readonly [string, DecisionQuestion][] => Array.isArray(input);

/**
 * Registers a run's questions under a decision id, stamping when the call
 * is about to start (the caller registers synchronously before starting
 * the run), and returns the id. A `decide()` call registers its first run
 * with no id; the fallback run reuses that id and names the native model
 * it answers for.
 *
 * Given the fallback's failed entries instead of a questions object, it
 * builds the questions, registers them the same way, and returns them.
 */
export function beginDecisionCapture(
  questions: Record<string, DecisionQuestion>,
  now?: () => number,
  decision?: string,
  fallbackFor?: string,
): string;
export function beginDecisionCapture(
  retry: readonly [string, DecisionQuestion][],
  now: (() => number) | undefined,
  decision: string,
  fallbackFor: string,
): Record<string, DecisionQuestion>;
export function beginDecisionCapture(
  input: Record<string, DecisionQuestion> | readonly [string, DecisionQuestion][],
  now?: () => number,
  decision?: string,
  fallbackFor?: string,
): string | Record<string, DecisionQuestion> {
  let questions: Record<string, DecisionQuestion>;
  if (isEntryList(input)) {
    questions = Object.fromEntries(input);
  } else {
    questions = input;
  }
  let id = decision;
  if (!id) {
    nextDecisionNumber += 1;
    id = `decision-${nextDecisionNumber}`;
  }
  decisionCaptures.set(questions, {
    decision: id,
    ...(fallbackFor ? { fallbackFor } : {}),
    at: (now ?? Date.now)(),
  });
  return Array.isArray(input) ? questions : id;
}

/**
 * Reports one model call to the service's `capture`, once, after the usage
 * loop. A capture that throws changes nothing: the answers stand as the
 * model returned them. A capture is called, never awaited.
 */
export function reportDecisionCall(
  options: Pick<DecisionModelsOptions, "capture" | "now">,
  input: {
    model: DecisionModel;
    caller: DecisionCaller;
    state: DecisionState;
    questions: Record<string, DecisionQuestion>;
    run: DecisionRun;
  },
): void {
  const meta = decisionCaptures.get(input.questions);
  if (!options.capture || !meta) return;
  const call: DecisionCall = {
    decision: meta.decision,
    ...(meta.fallbackFor ? { fallbackFor: meta.fallbackFor } : {}),
    at: meta.at,
    ms: (options.now ?? Date.now)() - meta.at,
    model: {
      id: input.model.id,
      native: input.model.native,
      ...(input.model.pick ? { pick: input.model.pick } : {}),
    },
    caller: input.caller,
    state: input.state,
    questions: input.questions,
    // Copy the run: `decide()` merges the fallback's answers into the
    // native run's record in place, and the capture must keep what this
    // call itself returned.
    run: { ...input.run, answers: { ...input.run.answers }, usage: [...input.run.usage] },
  };
  try {
    options.capture(call);
  } catch {
    // The capture is a record, not the answer: a throw here leaves the run as returned.
  }
}
