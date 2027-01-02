import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

/** The catalog line for the switch in Settings → General (docs/fork_card-mermaid.md). */
export const cardMermaidLines = {
  "card-mermaid": {
    area: "general",
    tier: "asked",
    change: "inf:settings:card-mermaid:set",
    current: "inf:settings:card-mermaid:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off, when asked, drawing the graphs cards hold as Mermaid text. Off, a card holding one goes back to its author to draw another way, and the card guides stop offering it. On by default.",
    toRequest: (v) => [v.enabled],
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) => `${v.enabled ? "draw" : "do not draw"} Mermaid graphs in cards`,
  },
} as const satisfies Record<string, ActionLine>;
