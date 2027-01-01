import type { LiveValidation } from "@shared/liveValidation";
import type { TaskService } from "./taskService";

/**
 * A task turned Careful: a gap the app accepted under Just handle it
 * (`answer.by` is "host") stops standing, so the proof read counts the check
 * as unproven again and a new gap request reaches the captain's own card. A
 * gap the captain accepted stays. Returns undefined when nothing changed.
 */
export function withoutAppGaps(state: LiveValidation | undefined): LiveValidation | undefined {
  if (!state?.permissions.some(isAppGap)) return undefined;
  const next = structuredClone(state);
  for (const permission of next.permissions) if (isAppGap(permission)) permission.state = "expired";
  next.stateRevision = (next.stateRevision ?? 0) + 1;
  return next;
}

function isAppGap(permission: LiveValidation["permissions"][number]): boolean {
  return (
    permission.state === "approved" &&
    permission.request.kind === "gap" &&
    permission.answer?.by === "host"
  );
}

/**
 * Run from the ready sweep (every minute, at boot and after a task's move):
 * each live task that reads Careful drops the gaps the app accepted. A task
 * reads its project's care live, whether it came from the project's setting,
 * a settings file that applied by itself or a move to another repository, so
 * no single edit marks it; a task's own care edit acts at once
 * (`taskFieldEdits.ts`).
 */
export function expireAppGapsWhereCareful(tasks: TaskService): void {
  for (const record of tasks.listLive()) {
    if (!withoutAppGaps(record.delivery?.liveValidation)) continue;
    if (tasks.policiesOf(record)?.rigor.value === "reviewed")
      tasks.delivery.expireAppGaps(record.id);
  }
}
