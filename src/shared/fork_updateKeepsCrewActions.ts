import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

/** The catalog line for the switch in Settings → General (docs/claude-client.md, "A conversation kept across an update"). */
export const updateKeepsCrewLines = {
  "update-keeps-crew": {
    area: "general",
    tier: "asked",
    change: "inf:settings:update-keeps-crew:set",
    current: "inf:settings:update-keeps-crew:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off keeping a Claude crewmate's conversation when an app update changes its instructions or tools, when asked. On, the conversation goes on and its next turn is told what changed. Off, it starts over after such an update. On by default.",
    toRequest: (v) => [v.enabled],
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) =>
      v.enabled
        ? "keep Claude crew conversations across an update"
        : "start Claude crew conversations over after an update",
  },
} as const satisfies Record<string, ActionLine>;
