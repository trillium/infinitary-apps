import type { SessionRecordStore } from "../storage/sessionRecordStore";

/**
 * Whether the app holds no sign that a conversation ever took a turn: no copy
 * of a transcript and no served prompt. Such a conversation has nothing to
 * lose, so it reopens under its own id; a new id would be as empty and would
 * queue one more restart message at every reopen. A contract stamp alone is
 * no turn: it is written as the session opens.
 */
export function neverTurned(store: SessionRecordStore, sessionId: string): boolean {
  return !store.has(sessionId) && !store.sidecar(sessionId).some((line) => line.kind === "served");
}
