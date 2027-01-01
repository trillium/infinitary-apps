import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

/** The catalog line for the switch in Settings → General (docs/alpha.md, "Fork versions"). */
export const aboutBuildVersionLines = {
  "about-build-version": {
    area: "general",
    tier: "asked",
    change: "inf:settings:about-build-version:set",
    current: "inf:settings:about-build-version:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off About Infinitary, in the Mac app menu, showing the full version of the build that runs, when asked. Off, it shows only the Infinitary version that build stands on. On by default.",
    toRequest: (v) => [v.enabled],
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) =>
      v.enabled
        ? "show this build's version in About Infinitary"
        : "show only Infinitary's own version in About Infinitary",
  },
} as const satisfies Record<string, ActionLine>;
