import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

/** The catalog line for the switch in Settings → General (docs/web-view.md, "Asking your approving devices"). */
export const pageApprovalsLines = {
  "unattended-page-press": {
    area: "general",
    tier: "asked",
    change: "inf:settings:unattended-page-press:set",
    current: "inf:settings:unattended-page-press:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off asking the approving devices for a web view page's press, when asked. On, a press on a web view page that needs the person confirmed, such as allowing a secret's use, opens no prompt on the first mate's computer and waits for a phone or computer set up to approve. Off, it asks for a fingerprint or password on the first mate's computer. On by default.",
    toRequest: (v) => [v.enabled],
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) =>
      v.enabled
        ? "ask the approving devices for a web view page's press"
        : "ask on this computer's screen for a web view page's press",
  },
} as const satisfies Record<string, ActionLine>;
