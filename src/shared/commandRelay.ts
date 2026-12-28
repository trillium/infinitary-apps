import { z } from "zod";

/**
 * What `infinitary-axi` on a computer whose window controls a first mate
 * elsewhere asks that first mate (`command-relay.md`, docs/connection.md,
 * "The window's own door"): one operation of the command's table, asked as
 * the captain at this computer. The window answers every window run and
 * window command list for its own screen, whichever verb sent it, and the
 * contract's listing itself.
 */
export const COMMAND_RELAY_CHANGE = "command-relay";

export const COMMAND_RELAY_OPS = [
  "captain.request",
  "captain.watch",
  "captain.connector",
  "inbox.note",
  "inbox.receipts",
] as const;
export type CommandRelayOp = (typeof COMMAND_RELAY_OPS)[number];

/** What the first mate answers: the operation's data, or the words it refused in. */
export const commandRelayAnswerSchema = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), data: z.record(z.string(), z.unknown()) }),
  z.strictObject({ ok: z.literal(false), invalid: z.boolean(), text: z.string() }),
]);
export type CommandRelayAnswer = z.infer<typeof commandRelayAnswerSchema>;

export const COMMAND_RELAY_WORDS = {
  // i18n-exempt: an answer a terminal command prints, never shown in the window
  noRelay:
    "The first mate this computer controls is older than this Infinitary and cannot take this command from here. Update it, then run the command again.",
  // i18n-exempt: an answer a terminal command prints, never shown in the window
  notOpen: "Infinitary is not open on this computer.",
  // i18n-exempt: an answer a terminal command prints, never shown in the window
  noFirstMate: "This computer's Infinitary could not reach its first mate, so nothing was sent.",
} as const;
