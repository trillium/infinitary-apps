import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

/**
 * The catalog line for Settings → General's card export switch (docs/card-export.md,
 * "The setting"): the home's own, so it reads and changes the same from every window.
 */
export const cardExportLines = {
  "card-export": {
    area: "general",
    tier: "asked",
    change: "inf:settings:card-export:set",
    current: "inf:settings:card-export:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Whether agents may export a card as a page, when asked: on (the default) lets the first mate and the crew write one card, open or closed, as one self-contained page; off makes every export refuse and says it is turned off in Settings. It changes no card and writes nothing by itself.",
    toRequest: (v) => [v.enabled],
    readValue: enabledValue,
    // i18n-exempt: an operation's saved title, written in English like every catalog line's done
    done: (v) => `card export ${v.enabled ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;
