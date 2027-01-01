import type { LiveValidation } from "@shared/liveValidation";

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
