import { AsyncLocalStorage } from "node:async_hooks";
import { connectorThrough, THROUGH_THE_COMMAND, type Through } from "@shared/through";

/** What else is so of the service asking, beside the grants it holds. */
export type ConnectorFacts = {
  /** The one project a client is limited to; absent for a service with no limit. */
  project?: string;
  /** No service's `connector` grant counts now: the captain turned admin programs off. */
  adminsOff?: boolean;
};

/**
 * Work the captain's own command, `infinitary-axi`, or a service the captain
 * connected asked for (docs/axi-commands.md, "Infinitary from your
 * terminal"; docs/connector.md; INF-1895): each acts as the captain, and what
 * it changes is recorded as the captain's from the command or the service, so
 * the record and the first mate can tell it from a click in the window. Only
 * the command's door enters either.
 */
export type Asking =
  | { kind: "command" }
  | ({
      kind: "connector";
      service: string;
      /** Whether the service holds the grant for a consent kind (`@shared/connector`). */
      holds: (kind: string) => boolean;
    } & ConnectorFacts);

const asking = new AsyncLocalStorage<Asking>();

/** The `through` an event the captain's command caused carries in its data. */
export { THROUGH_THE_COMMAND };

export function asTheCommand<T>(work: () => T): T {
  return asking.run({ kind: "command" }, work);
}

/** Work a connected service asked for: recorded From the service, and pressing a consent only on its grant. */
export function asTheConnector<T>(
  service: string,
  holds: (kind: string) => boolean,
  work: () => T,
  { project, adminsOff }: ConnectorFacts = {},
): T {
  return asking.run(
    {
      kind: "connector",
      service,
      holds,
      ...(project ? { project } : {}),
      ...(adminsOff ? { adminsOff } : {}),
    },
    work,
  );
}

export function askedFromTheCommand(): boolean {
  return asking.getStore() !== undefined;
}

/** The connected service asking now, when one is. */
export function connectorNow(): Extract<Asking, { kind: "connector" }> | undefined {
  const now = asking.getStore();
  return now?.kind === "connector" ? now : undefined;
}

/**
 * The mark a record the captain writes now carries: `command` while a
 * request of the captain's command runs, `connector:<service>` for a
 * connected service's, else none (the window).
 */
export function throughNow(): Through | undefined {
  const now = asking.getStore();
  if (!now) return undefined;
  return now.kind === "connector" ? connectorThrough(now.service) : THROUGH_THE_COMMAND;
}
