import { AsyncLocalStorage } from "node:async_hooks";
import {
  connectorThrough,
  THROUGH_THE_COMMAND,
  THROUGH_THE_PAGE,
  type Through,
} from "@shared/through";

/**
 * Work the captain's own command, `infinitary-axi`, or a service the captain
 * connected asked for (docs/axi-commands.md, "Infinitary from your
 * terminal"; docs/connector.md; INF-1895): each acts as the captain, and what
 * it changes is recorded as the captain's from the command or the service, so
 * the record and the first mate can tell it from a click in the window. A
 * press on a private card page is marked the same way, by the page's own door.
 */
export type Asking =
  | { kind: "command" }
  | { kind: "page"; here: boolean }
  | {
      kind: "connector";
      service: string;
      /** Whether the service holds the grant for a consent kind (`@shared/connector`). */
      holds: (kind: string) => boolean;
      /** The one project a client is limited to; absent for a service with no limit. */
      project?: string;
    };

const asking = new AsyncLocalStorage<Asking>();

/** The `through` an event the captain's command caused carries in its data. */
export { THROUGH_THE_COMMAND };

export function asTheCommand<T>(work: () => T): T {
  return asking.run({ kind: "command" }, work);
}

/** Work a press or reply on a private card page asked for (docs/card-pages.md). */
export function asFromThePage<T>(work: () => T, here: boolean): T {
  return asking.run({ kind: "page", here }, work);
}

/** Whether a card page's press on another device asks now, one the app cannot name. */
export function askedFromAPageElsewhere(): boolean {
  const now = asking.getStore();
  return now?.kind === "page" && !now.here;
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

export function askedFromTheCommand(): boolean {
  return asking.getStore() !== undefined;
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
 * The mark a record the captain writes now carries: `command` while a
 * request of the captain's command runs, `page` for a card page's press,
 * `connector:<service>` for a connected service's, else none (the window).
 */
export function throughNow(): Through | undefined {
  const now = asking.getStore();
  if (!now) return undefined;
  if (now.kind === "page") return THROUGH_THE_PAGE;
  return now.kind === "connector" ? connectorThrough(now.service) : THROUGH_THE_COMMAND;
}
