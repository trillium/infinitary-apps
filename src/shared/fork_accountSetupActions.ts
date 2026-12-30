import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

/** The catalog line for the switch in Settings → Intelligence (docs/helper/fork_account-commands.md). */
export const accountSetupLines = {
  "account-setup": {
    area: "intelligence",
    tier: "asked",
    change: "inf:settings:account-setup:set",
    current: "inf:settings:account-setup:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off setting up accounts from the infinitary-axi account command and by a connected program's add_connection, when asked. Off, both are refused and the command still lists accounts. On by default.",
    toRequest: (v) => [v.enabled],
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) =>
      `${v.enabled ? "set up" : "do not set up"} accounts from the command and connected programs`,
  },
} as const satisfies Record<string, ActionLine>;
