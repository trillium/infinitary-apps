import { AsyncLocalStorage } from "node:async_hooks";
import {
  connectorThrough,
  type MarkedThrough,
  THROUGH_THE_COMMAND,
  THROUGH_THE_VOICE,
  type Through,
} from "@shared/through";

/**
 * Work the captain's own command, `infinitary-axi`, or a service the captain
 * connected asked for (docs/axi-commands.md, "Infinitary from your
 * terminal"; docs/connector.md; INF-1895): each acts as the captain, and what
 * it changes is recorded as the captain's from the command or the service, so
 * the record and the first mate can tell it from a click in the window. Only
 * the command's door enters either.
 *
 * A call's voice answering the card in front (docs/live-voice.md,
 * "Answering the card in front") acts as the captain's hand the same way,
 * and what it changes is recorded as through the voice. Only the call's
 * own press enters that.
 */
export type Asking =
  | { kind: "command" }
  | {
      kind: "connector";
      service: string;
      /** Whether the service holds the grant for a consent kind (`@shared/connector`). */
      holds: (kind: string) => boolean;
      /** The one project a client is limited to; absent for a service with no limit. */
      project?: string;
    }
  | { kind: "voice" };

const asking = new AsyncLocalStorage<Asking>();

/** The `through` an event the captain's command caused carries in its data. */
export { THROUGH_THE_COMMAND, THROUGH_THE_VOICE };

export function asTheCommand<T>(work: () => T): T {
  return asking.run({ kind: "command" }, work);
}

/** Work a connected service asked for: recorded From the service, and pressing a consent only on its grant. */
export function asTheConnector<T>(
  service: string,
  holds: (kind: string) => boolean,
  work: () => T,
  project?: string,
): T {
  return asking.run({ kind: "connector", service, holds, ...(project ? { project } : {}) }, work);
}

/** Runs `work` as a call's voice pressing for the captain. */
export function asTheVoice<T>(work: () => T): T {
  return asking.run({ kind: "voice" }, work);
}

/**
 * Runs `work` as the core's own, asked by no one, even inside a request that
 * started it: a timer or promise keeps the ask of the work that set it, so a
 * read a service's press set going would otherwise read as that service.
 */
export function asTheCore<T>(work: () => T): T {
  return asking.exit(work);
}

/** Whether the captain's command or a connected service asks now; a call's voice is not either. */
export function askedFromTheCommand(): boolean {
  const now = asking.getStore();
  return now !== undefined && now.kind !== "voice";
}

/** The connected service asking now, when one is. */
export function connectorNow():
  | { service: string; holds: (kind: string) => boolean; project?: string }
  | undefined {
  const now = asking.getStore();
  return now?.kind === "connector"
    ? { service: now.service, holds: now.holds, ...(now.project ? { project: now.project } : {}) }
    : undefined;
}

/**
 * The mark a choice, thread line or timeline entry the captain makes now
 * carries: `command` while a request of the captain's command runs,
 * `connector:<service>` for a connected service's, `voice` while a call's
 * voice presses, else none (the window).
 */
export function throughNow(): MarkedThrough | undefined {
  return asking.getStore()?.kind === "voice" ? THROUGH_THE_VOICE : messageThroughNow();
}

/** The mark a message carries: the command's or a service's, since one said on a call is `spoken`. */
export function messageThroughNow(): Through | undefined {
  const now = asking.getStore();
  if (!now || now.kind === "voice") return undefined;
  return now.kind === "connector" ? connectorThrough(now.service) : THROUGH_THE_COMMAND;
}
