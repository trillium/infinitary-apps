import { z } from "zod";

/** The captain's own command's name, which the window and the first mate show beside its mark. */
export const CAPTAIN_COMMAND = "infinitary-axi";

export const THROUGH_THE_COMMAND = "command" as const;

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
 * record saved before the mark.
 */
export type Through = typeof THROUGH_THE_COMMAND | `connector:${string}`;

export const throughSchema = z.union([
  z.literal(THROUGH_THE_COMMAND),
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
  return through === THROUGH_THE_COMMAND ? CAPTAIN_COMMAND : through.slice(CONNECTOR_PREFIX.length);
}

/**
 * A choice, a press or a thread line a call's voice made on the card in
 * front for the captain (docs/live-voice.md, "Answering the card in
 * front"): the voice did what the captain's hand would, with no first mate
 * turn between. A message is never marked so; one said on a call is
 * `spoken` instead.
 */
export const THROUGH_THE_VOICE = "voice" as const;

/**
 * What a choice, a thread line or a timeline entry may be marked with: the
 * command, a connected service (`connector:<service>`) or a call's voice.
 */
export const markedThroughSchema = z.union([throughSchema, z.literal(THROUGH_THE_VOICE)]) as z.ZodType<MarkedThrough>;
export type MarkedThrough = Through | typeof THROUGH_THE_VOICE;

/** A saved mark as it reads back: one the app knows, else none. */
export function markedThroughOf(value: unknown): MarkedThrough | undefined {
  return value === THROUGH_THE_VOICE ? value : throughOf(value);
}
