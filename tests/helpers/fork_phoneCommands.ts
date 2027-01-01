import type { Core } from "@core/index";
import { nameTasksInReplies } from "./fork_messageKeys";
import { phoneScreensControls } from "./phoneScreens";

/**
 * The commands of the fork's own parts on the phone's test home, so
 * phoneHome.ts carries one call for them all (.capabilities/fork-pathway-check.md).
 */
export function forkPhoneCommands(core: Core) {
  const screens = phoneScreensControls(core);
  return {
    async command(key: string, body: Parameters<typeof screens.command>[1]) {
      if (key === "POST conversation-names-tasks") return nameTasksInReplies(core);
      return screens.command(key, body);
    },
  };
}
