import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

/** The catalog line for the switch in Settings → Intelligence (docs/quota.md, "A limit that resets early"). */
export const earlyResetLines = {
  "early-reset": {
    area: "intelligence",
    tier: "asked",
    change: "inf:settings:early-reset:set",
    current: "inf:settings:early-reset:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off that work a spent limit stopped goes on by itself once a reading of another account of the same login shows the limit reset before the time its provider named, when asked. Off, only the held account's own reading ends its hold early. On by default.",
    toRequest: (v) => [v.enabled],
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) => `${v.enabled ? "restart" : "do not restart"} work when a limit resets early`,
  },
} as const satisfies Record<string, ActionLine>;
