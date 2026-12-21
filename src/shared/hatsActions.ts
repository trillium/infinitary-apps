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
  // Its own row, written only while off (docs/saved-data-compatibility.md), so
  // the strict hats row stays as every older build reads it.
  "hats-type-at-cursor": {
    area: "general",
    tier: "asked",
    change: "inf:settings:type-at-cursor:set",
    current: "inf:settings:type-at-cursor:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: 'Turn on or off that Cursorless commands such as "bring cap" type at the cursor in an input box (Settings, Keyboard, Cursorless). On by default. Password boxes never take typed words.',
    toRequest: (v) => [v.on],
    reverse: (_v, before) => (typeof before.on === "boolean" ? { on: before.on } : null),
    readValue: (c) => ({ on: c !== false }),
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `type at the cursor in input boxes ${v.on ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;
