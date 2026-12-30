import { runsOnAskedModel } from "../computers/fork_laneAsk";
import type { TaskRecord } from "../storage/taskRecords";
import type { CrewCore } from "./crewCore";
import type { TaskRuntime } from "./crewRuntime";

/**
 * The last guard of a task's own model (fork; docs/helper/fork_usage-lanes.md):
 * a start, a reopen and every move already refuse another model, and Claude's
 * own fallback is switched off for a pinned task. Should a client answer on
 * another model all the same, its turn is stopped at the first word of it, so
 * the task draws no further on an allowance nobody named.
 */

/** What the timeline adds to the line that says which model answered; undefined when the task's own did. */
export function offLaneWords(
  record: Pick<TaskRecord, "shape">,
  served: { provider: string; id: string },
): string | undefined {
  if (runsOnAskedModel(record, served)) return undefined;
  // i18n-exempt: the task's timeline line, in the English update_task writes its lines in
  return `This task is asked to run on ${record.shape?.model_ask} alone, so its turn was stopped.`;
}

/** Stops the turn another model is answering; the task keeps its conversation and waits. */
export function stopOffLane(core: CrewCore, task: TaskRuntime): void {
  if (!task.turn.busy || !task.session) return;
  const undo = task.turn.request("stop");
  task.session.abort().then(
    () => core.turns.confirmTurn(task),
    (caught: unknown) => {
      undo();
      console.warn("[crew] a turn on another model could not be stopped:", caught);
    },
  );
}
