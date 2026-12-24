import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

export const toolActivityLines = {
  // docs/tool-activity.md: the live page of tool calls, on by default.
  "tool-activity": {
    area: "integrations",
    tier: "asked",
    change: "inf:settings:tool-activity:set",
    current: "inf:settings:tool-activity:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off the live page that shows each tool call the first mate, the crew and connected programs make, and each Infinitary command, with what ran and what came back, for the captain's display (Settings → Integrations, Tool calls on a display). On by default. A packaged home also sends each call to the fleet's event listener for Sidecar; off stops that too, forgets every call shown and closes the page.",
    toRequest: (v) => [v.enabled],
    reverse: (_v, before) =>
      typeof before.enabled === "boolean" ? { enabled: before.enabled } : null,
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) => `tool calls ${v.enabled ? "show" : "no longer show"} on a display`,
  },
} as const satisfies Record<string, ActionLine>;
