import type { Core } from "@core/index";
import { nameTasksInReplies } from "./fork_messageKeys";
import { ownPushCommand } from "./fork_phoneOwnPush";
import { phoneScreensControls } from "./phoneScreens";

/**
 * The commands of the fork's own parts on the phone's test home, so
 * phoneHome.ts carries one call for them all (.capabilities/fork-pathway-check.md).
 */
export function forkPhoneCommands(core: Core, controls?: Parameters<typeof ownPushCommand>[2]) {
  const screens = phoneScreensControls(core);
  return {
    async command(key: string, body: Parameters<typeof screens.command>[1]) {
      if (key === "POST conversation-names-tasks") return nameTasksInReplies(core);
      return (await ownPushCommand(core, key, controls)) ?? screens.command(key, body);
    },
  };
}
