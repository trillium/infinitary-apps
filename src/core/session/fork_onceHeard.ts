import type { ModelSession } from "./session";

/**
 * Runs `hear` once someone listens to the session and has heard what it did
 * before that. Only a session another process holds keeps those events
 * (`PlacedSession.onceHeard`), and it gives them to its first listener alone,
 * which must be the one that owns it; any other runs `hear` now.
 */
export function onceHeard(session: ModelSession, hear: () => void): void {
  const { onceHeard: later } = session as { onceHeard?: (run: () => void) => void };
  if (later) later.call(session, hear);
  else hear();
}
