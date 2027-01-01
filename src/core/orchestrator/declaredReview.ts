import { TaskService } from "../tasks/taskService";
import type { ReportDeclaration } from "../tasks/taskTurns";
import type { CrewCore } from "./crewCore";
import type { TaskRuntime } from "./crewRuntime";

/**
 * A Careful builder's `ready_for_review` report starts its independent
 * review the way the captain's Review carefully does (`commissionReview`,
 * `MergeCardActions.reviewFromCard`), so the first mate is not woken only to
 * start it (docs/delivery-rigor.md, "A review the builder declares ready").
 * The builder declares and the app carries it out: nothing here infers
 * readiness from passed checks or from the report's words.
 *
 * The declaration counts only on a report that says nothing else holds the
 * version: no stop, wait, check-back, finish, recovery or work wait, no
 * waits on other tasks, no open question for the captain, and no work still
 * running (`workStillRuns`, passed in as `runs`). Careful work committed with
 * no review open and no pass covering it is `carefulUnreviewed`, a typed
 * fact of the idle ladder; unread proof keeps its own first mate wake.
 * Any other case returns false and the first mate is woken as before.
 */
export async function startDeclaredReview(
  core: CrewCore,
  task: TaskRuntime,
  declared: ReportDeclaration | undefined,
  runs: boolean,
): Promise<boolean> {
  if (declared?.readyForReview !== true || runs) return false;
  if (
    declared.stop ||
    declared.wait ||
    declared.finished ||
    declared.checkBack ||
    declared.workWait ||
    declared.recoveryWays ||
    declared.waitsOn?.length
  )
    return false;
  const { tasks } = core.options;
  const builder = tasks.get(task.id);
  if (!builder || TaskService.isClosed(builder)) return false;
  const witnesses = core.ladder.witnesses(task.id, core.now());
  if (!witnesses.carefulUnreviewed || witnesses.proofUnread || witnesses.decisionCardOpen)
    return false;
  const { taskWaits } = core.ladder;
  if (taskWaits.unstartedWaits(builder).length > 0 || taskWaits.heldOn(builder).length > 0)
    return false;
  try {
    const { taskId, review } = await core.intake.commissionReview(
      {
        // i18n-exempt: the review task's title, the same words Review carefully gives it
        title: `Review: ${builder.title}`,
        intent: builder.intent ?? { goal: builder.goal?.trim() || builder.title, userWords: "" },
        ...(builder.repoId ? { repoId: builder.repoId } : {}),
      },
      builder.id,
    );
    const started = tasks.get(taskId);
    // i18n-exempt: a note on the task's timeline, written for the crew
    tasks.note(
      builder.id,
      `the app started review ${started?.key || taskId} of version ${review.head.slice(0, 7)}, which the builder's report declared ready${review.uncommitted ? "; edits not yet committed are not in it" : ""}`,
      { news: true, data: { reviewTaskId: taskId } },
    );
    return true;
  } catch (caught) {
    // The first mate is woken as for any Careful work, and says why in its note.
    const message = caught instanceof Error ? caught.message : String(caught);
    // i18n-exempt: a note on the task's timeline, written for the crew
    tasks.note(
      builder.id,
      `the app could not start the review the report declared ready: ${message}`,
      {
        news: true,
      },
    );
    return false;
  }
}
