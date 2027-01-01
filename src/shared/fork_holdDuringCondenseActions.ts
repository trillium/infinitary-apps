import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

export const holdDuringCondenseLines = {
  // docs/inbox.md, "Held during a condense".
  "hold-during-condense": {
    area: "general",
    tier: "asked",
    change: "inf:settings:hold-during-condense:set",
    current: "inf:settings:hold-during-condense:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn Hold messages during a condense (Settings, General) on or off. On, the default, messages sent while the first mate's conversation condenses wait and arrive together once it ends; off, each is steered into it at once.",
    toRequest: (v) => [v.enabled],
    reverse: (_v, before) =>
      typeof before.enabled === "boolean" ? { enabled: before.enabled } : null,
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) => `hold messages during a condense ${v.enabled ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;
