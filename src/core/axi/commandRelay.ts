import type { CommandRelayAnswer, CommandRelayOp } from "@shared/commandRelay";
import type { CommandDoor } from "./commandDoor";

/**
 * Where a command run on a computer whose window controls this first mate
 * is answered (`inf:command:op`): the captain's command door, which starts
 * after the core does, so the core's request waits here for it.
 */
export class CommandRelay {
  private door: Pick<CommandDoor, "relay"> | undefined;

  use(door: Pick<CommandDoor, "relay">): void {
    this.door = door;
  }

  async run(op: CommandRelayOp, input: Record<string, unknown>): Promise<CommandRelayAnswer> {
    // i18n-exempt: a terminal answer to the command, which the first mate's own door words the same way
    if (!this.door)
      return {
        ok: false,
        invalid: false,
        text: "Infinitary is still starting, so nothing was sent.",
      };
    return this.door.relay(op, input);
  }
}
