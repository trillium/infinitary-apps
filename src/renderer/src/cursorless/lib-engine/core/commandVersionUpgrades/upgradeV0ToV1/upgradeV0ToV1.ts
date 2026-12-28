import type { CommandV0, CommandV1 } from "../../../../lib-common/index";

export function upgradeV0ToV1(command: CommandV0): CommandV1 {
  return { ...command, version: 1 };
}
