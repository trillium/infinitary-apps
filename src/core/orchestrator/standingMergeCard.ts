import type { MergeCardRequest } from "@shared/changePresentation";
import type { InboxRow } from "../storage/inboxStore";
import type { StandingMergeCard } from "../storage/taskRecordTypes";
import type { TaskService } from "../tasks/taskService";
import type { MergeCardWalk } from "./mergeCardSteps";

/**
 * A show_merge_card call that stopped only because its checks were still
 * running stays standing for that version, and the app finishes it when the
 * checks pass at the same version (docs/delivery-rigor.md, "A standing merge
 * card call"). The crewmate declares; the app carries the declaration out and
 * never infers readiness from passed checks. With autonomy on, the card it
 * shows merges the change, so the only way a card appears here is a recorded
 * call of the task's own crewmate whose version, story revision and words the
 * card still matches.
 *
 * Cancelled, with the crewmate woken as before: a failed check, a new commit
 * or story, and any new message for the task (`cancelOnMessage`).
 */

type Tasks = Pick<TaskService, "get" | "delivery">;

/** Keep the call that just stopped on running checks, replacing any earlier one. */
export function keepStanding(
  tasks: Tasks,
  taskId: string,
  ready: NonNullable<MergeCardWalk["ready"]>,
  request: MergeCardRequest,
  at: number,
): void {
  const standing: StandingMergeCard = {
    head: ready.head,
    revision: ready.revision,
    request,
    at,
  };
  tasks.delivery.recordChangeEvidence(taskId, { standingMerge: standing });
}

export function dropStanding(tasks: Tasks, taskId: string): void {
  if (tasks.get(taskId)?.delivery?.standingMerge === undefined) return;
  tasks.delivery.recordChangeEvidence(taskId, { standingMerge: undefined });
}

/**
 * Host wakes that report the checks themselves and so never cancel the call
 * they would finish; every other row for the task is a message that does.
 */
const KEEPS_STANDING: ReadonlySet<string> = new Set(["checks-settled"]);

/** The inbox listener: a new row for the task cancels its standing call. */
export function cancelOnMessage(tasks: Tasks, row: InboxRow): void {
  if (row.facts?.kind !== undefined && KEEPS_STANDING.has(row.facts.kind)) return;
  dropStanding(tasks, row.recipient);
}

export type FinishDeps = {
  tasks: Tasks;
  /** The task's merge-card walk with no new story: it repeats nothing already done. */
  walk(taskId: string): Promise<MergeCardWalk>;
  /** show_merge_card's last steps under the task's own showing mark, for the recorded request. */
  show(
    taskId: string,
    walk: MergeCardWalk,
    request: MergeCardRequest,
    outcome: { shown: boolean },
  ): Promise<boolean>;
};

/**
 * Finish the task's standing call after its checks passed. True only when
 * the card went up; every other answer leaves the caller to wake the
 * crewmate as it always did. A call whose version or story moved is dropped.
 */
export async function finishStanding(deps: FinishDeps, taskId: string): Promise<boolean> {
  const standing = deps.tasks.get(taskId)?.delivery?.standingMerge;
  if (!standing) return false;
  try {
    const walk = await deps.walk(taskId);
    const ready = walk.ready;
    if (!ready || ready.head !== standing.head || ready.revision !== standing.revision) {
      dropStanding(deps.tasks, taskId);
      return false;
    }
    // A message that arrived while the walk ran cancelled the call.
    if (deps.tasks.get(taskId)?.delivery?.standingMerge?.at !== standing.at) return false;
    const outcome = { shown: false };
    await deps.show(taskId, walk, standing.request, outcome);
    return outcome.shown;
  } catch (caught) {
    console.warn("[crew] standing merge card not finished:", caught);
    return false;
  }
}
