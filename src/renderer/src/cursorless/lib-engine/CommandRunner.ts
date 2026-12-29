import type { CommandComplete, CommandResponse } from "../lib-common/index";

export interface CommandRunner {
  run(command: CommandComplete): Promise<CommandResponse>;
}
