import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

/** The catalog line for the switch in Settings → General (docs/task-board.md, "A stop the crew declared"). */
export const retiredDirectionWakesLines = {
  "retired-direction-wakes": {
    area: "general",
    tier: "asked",
    change: "inf:settings:retired-direction-wakes:set",
    current: "inf:settings:retired-direction-wakes:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off, when asked, being told when a standing direction is retired about each task in the backlog its crew stopped, or you parked, for that direction. Off, those tasks wait until someone starts them. On by default.",
    toRequest: (v) => [v.enabled],
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) =>
      `${v.enabled ? "tell" : "do not tell"} the first mate of work a retired direction held`,
  },
} as const satisfies Record<string, ActionLine>;
