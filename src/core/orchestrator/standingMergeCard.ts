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
 * The inbox listener: any new row for the task cancels its standing call,
 * the host's own checks notices included. A first failure's steer would
 * otherwise leave the call to show a card on a later green rerun at the
 * same head, which no one declared.
 */
export function cancelOnMessage(tasks: Tasks, row: InboxRow): void {
  dropStanding(tasks, row.recipient);
}

export type FinishDeps = {
  tasks: Tasks;
  /**
   * The task's merge-card walk with no new story (it repeats nothing already
   * done), then `accept`: it returns the request to show, or nothing to stop.
   * The walk and the card run under the task's own showing mark. True only
   * when the card went up.
   */
  show(
    taskId: string,
    accept: (walk: MergeCardWalk) => MergeCardRequest | undefined,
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
  // A task moved to the backlog after its call stood is not asking for a card.
  if (deps.tasks.get(taskId)?.backlogSince != null) {
    dropStanding(deps.tasks, taskId);
    return false;
  }
  try {
    return await deps.show(taskId, (walk) => {
      const ready = walk.ready;
      if (!ready || ready.head !== standing.head || ready.revision !== standing.revision) {
        dropStanding(deps.tasks, taskId);
        return undefined;
      }
      // A backlog move leaves the record in place, so the walk's own wait is checked again.
      if (deps.tasks.get(taskId)?.backlogSince != null) {
        dropStanding(deps.tasks, taskId);
        return undefined;
      }
      // A message that arrived while the walk ran cancelled the call.
      if (deps.tasks.get(taskId)?.delivery?.standingMerge?.at !== standing.at) return undefined;
      return standing.request;
    });
  } catch (caught) {
    console.warn("[crew] standing merge card not finished:", caught);
    return false;
  }
}
