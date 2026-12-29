/**
 * The client copy (docs/client-copy.md): one project's finished work as a
 * read-only page the captain can send a client. The crew's command name and
 * the card authors a copy admits are shared by the command and the export.
 */

import type { CardAuthor } from "./cards";

/** The crew's command for a client copy (docs/axi-commands.md, "The client copy command"). */
export const CLIENT_COPY_COMMAND = "infinitary-client-copy-axi";

/**
 * The authors whose closed cards a copy lists: the crew's own decisions and
 * notes. A card the host raised (a stall, an integration or secret approval)
 * carries a crew's last lines, reasons or computer names, so none is listed.
 */
export const CLIENT_COPY_AUTHORS = [
  "crewmate",
  "firstmate",
] as const satisfies readonly CardAuthor[];
