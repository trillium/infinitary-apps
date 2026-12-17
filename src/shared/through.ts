import { z } from "zod";

/** The captain's own command's name, which the window and the first mate show beside its mark. */
export const CAPTAIN_COMMAND = "infinitary-axi";

export const THROUGH_THE_COMMAND = "command" as const;
export const THROUGH_THE_PAGE = "page" as const;

/**
 * A connected service's name: one short word of safe characters.
 * `infinitary-axi` is refused: the command's own through mark reads "From infinitary-axi", and a service must not borrow it.
 */
export const CONNECTOR_NAME = /^(?!infinitary-axi$)[a-z0-9][a-z0-9._-]{0,39}$/i;
const CONNECTOR_PREFIX = "connector:";

/**
 * How the captain's words or choice reached the app when not from the
 * window (docs/axi-commands.md, "Infinitary from your terminal";
 * docs/connector.md): `command` is the captain's own command,
 * `infinitary-axi`, run by the captain, a script or an agent of theirs, with
 * the window's authority; `connector:<service>` is an outside service the
 * captain connected, named as it connected. Absent is the window, or a
 * record saved before the mark; `page` is a private card page
 * (docs/card-pages.md), which acts as the captain.
 */
export type Through =
  | typeof THROUGH_THE_COMMAND
  | typeof THROUGH_THE_PAGE
  | `connector:${string}`;

export const throughSchema = z.union([
  z.literal(THROUGH_THE_COMMAND),
  z.literal(THROUGH_THE_PAGE),
  z
    .string()
    .startsWith(CONNECTOR_PREFIX)
    .refine((value) => CONNECTOR_NAME.test(value.slice(CONNECTOR_PREFIX.length))),
]) as z.ZodType<Through>;

export function connectorThrough(service: string): Through {
  return `${CONNECTOR_PREFIX}${service}`;
}

/** A stored mark read back as a mark, or nothing for a value no mark of ours. */
export function throughOf(raw: unknown): Through | undefined {
  const read = throughSchema.safeParse(raw);
  return read.success ? read.data : undefined;
}

/** The name the window and the first mate show after "From": the command's, or the service's. */
export function throughName(through: Through): string {
  if (through === THROUGH_THE_COMMAND) return CAPTAIN_COMMAND;
  // i18n-exempt: the record and the first mate read English; the window has its own words
  if (through === THROUGH_THE_PAGE) return "the card page";
  return through.slice(CONNECTOR_PREFIX.length);
}
