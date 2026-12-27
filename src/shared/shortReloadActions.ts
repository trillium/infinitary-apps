import { z } from "zod";
import type { ActionLine } from "./actions";
import type { ShortReloadSettings } from "./shortReload";

/**
 * The catalog line for the Short reload after a condense switch
 * (docs/orchestrator-contract.md, "The short reload"): the same request
 * Settings → General sends, on the captain's ask.
 */
export const shortReloadLines = {
  "short-reload": {
    area: "general",
    tier: "asked",
    change: "inf:settings:short-reload:set",
    current: "inf:settings:short-reload:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn Short reload after a condense (Settings, General) on or off, when asked. On (the default) gives the first mate a short index of the crew, open cards and open messages after a condense and in a new conversation; off gives it every full row again.",
    toRequest: (v) => [{ enabled: v.enabled as boolean }],
    readValue: (c) => ({ enabled: (c as ShortReloadSettings).enabled }),
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `Short reload after a condense ${v.enabled ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;
