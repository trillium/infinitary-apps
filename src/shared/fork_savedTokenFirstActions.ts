import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

/** The catalog line for the switch in Settings → Intelligence (docs/claude-client.md, "Accounts connected before the update"). */
export const savedTokenFirstLines = {
  "saved-token-first": {
    area: "intelligence",
    tier: "asked",
    change: "inf:settings:saved-token-first:set",
    current: "inf:settings:saved-token-first:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off trying a setup token already saved for the same Claude login before the card that asks to sign in once more, when asked. Off, the card is raised at once. On by default.",
    toRequest: (v) => [v.enabled],
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) => `${v.enabled ? "try" : "do not try"} a saved setup token before asking to sign in`,
  },
} as const satisfies Record<string, ActionLine>;
