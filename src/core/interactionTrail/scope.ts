import { AsyncLocalStorage } from "node:async_hooks";
import type { TrailId } from "@shared/interactionTrail";

const pressed = new AsyncLocalStorage<TrailId>();

/**
 * Runs a request a press in the window started under that press's
 * correlation id (docs/interaction-trail.md), so a request it sends on to
 * the controlled home carries the same id.
 */
export function asInteraction<T>(id: TrailId, work: () => T): T {
  return pressed.run(id, work);
}

/** The correlation id of the press whose request this work began with, if any. */
export function interactionId(): TrailId | undefined {
  return pressed.getStore();
}
