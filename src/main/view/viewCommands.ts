import { contractChange, listsChange } from "@core/connection/contractChanges";
import type { HomeLink } from "@core/devices/homeLink";
import {
  COMMAND_RELAY_CHANGE,
  COMMAND_RELAY_WORDS,
  type CommandRelayAnswer,
  type CommandRelayOp,
  commandRelayAnswerSchema,
} from "@shared/commandRelay";
import { z } from "zod";

/** A command run on this computer, relayed to the first mate (`command-relay.md`). */
const COMMAND_RELAY = contractChange(COMMAND_RELAY_CHANGE);

/** The two facts of the integrations list that say whether the command is on: its inbox row, and that row's pause. */
const INBOX_ROWS = z.object({
  integrations: z.array(z.object({ kind: z.string(), paused: z.boolean() })),
});

/**
 * What a window that controls a first mate elsewhere keeps for the command
 * door it opens (`WindowDoor`; docs/connection.md, "The window's own door"):
 * each operation sent over the window's connection, and the command's switch
 * as the first mate last said it, so no window command makes a trip to learn it.
 */
export class ViewCommands {
  private switchOn: boolean | null = null;

  constructor(private readonly link: Pick<HomeLink, "invoke" | "state">) {}

  /** The first mate's inbox row, kept and not paused, in its integrations list; null until heard. */
  get on(): boolean | null {
    return this.switchOn;
  }

  /** One operation, as the captain at this computer. */
  async relay(op: CommandRelayOp, input: Record<string, unknown>): Promise<CommandRelayAnswer> {
    const { homeChanges } = this.link.state();
    // Before a first welcome the home's changes are unknown: the link's own
    // out-of-reach error answers, never a word that it is older.
    if (homeChanges !== null && !listsChange(homeChanges, COMMAND_RELAY))
      throw new Error(COMMAND_RELAY_WORDS.noRelay);
    return commandRelayAnswerSchema.parse(await this.link.invoke("inf:command:op", [op, input]));
  }

  /** The integrations list, from a push or a read. */
  heardSwitch(payload: unknown): void {
    const heard = INBOX_ROWS.safeParse(payload);
    if (heard.success)
      this.switchOn = heard.data.integrations.some((row) => row.kind === "inbox" && !row.paused);
  }

  /** Reads the list now, at each welcome; out of reach, the next welcome reads it. */
  async readSwitch(): Promise<void> {
    try {
      this.heardSwitch(await this.link.invoke("inf:integrations:list", []));
    } catch {
      // Out of reach: the next welcome reads it.
    }
  }
}
