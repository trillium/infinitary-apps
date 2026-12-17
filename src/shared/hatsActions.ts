import { z } from "zod";
import type { ActionLine } from "./actions";
import type { HatsSettings } from "./hats";

/** The catalog line for the Cursorless switch and Show hats at start (docs/hats.md). */
export const hatsLines = {
  hats: {
    area: "general",
    tier: "asked",
    change: "inf:settings:hats:set",
    current: "inf:settings:hats:get",
    value: z
      .strictObject({ enabled: z.boolean().optional(), showOnStart: z.boolean().optional() })
      .refine((v) => v.enabled !== undefined || v.showOnStart !== undefined, {
        // i18n-exempt: served to the first mate, a model, never shown
        message: "hats needs enabled or showOnStart",
      }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn Cursorless hats (Settings, Keyboard) on or off, or choose whether they show when it turns on. The colors, shapes, size and height rows stay in Settings.",
    toRequest: (v, c) => [
      {
        ...(c as HatsSettings),
        ...(v.enabled === undefined ? {} : { enabled: v.enabled as boolean }),
        ...(v.showOnStart === undefined ? {} : { showOnStart: v.showOnStart as boolean }),
      },
    ],
    readValue: (c) => ({
      enabled: (c as HatsSettings).enabled,
      showOnStart: (c as HatsSettings).showOnStart,
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `Cursorless hats ${v.enabled === false ? "off" : v.enabled ? "on" : "unchanged"}`,
  },
} as const satisfies Record<string, ActionLine>;
