import { z } from "zod";
import type { ActionLine } from "./actions";
import { type HatsSettings, typesAtCursor, withTypeAtCursor } from "./hats";

/** The catalog line for the Cursorless switch and Show hats at start (docs/hats.md). */
export const hatsLines = {
  hats: {
    area: "general",
    tier: "asked",
    change: "inf:settings:hats:set",
    current: "inf:settings:hats:get",
    value: z
      .strictObject({
        enabled: z.boolean().optional(),
        showOnStart: z.boolean().optional(),
        typeAtCursor: z.boolean().optional(),
      })
      .refine(
        (v) =>
          v.enabled !== undefined || v.showOnStart !== undefined || v.typeAtCursor !== undefined,
        {
          // i18n-exempt: served to the first mate, a model, never shown
          message: "hats needs enabled, showOnStart or typeAtCursor",
        },
      ),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn Cursorless hats (Settings, Keyboard) on or off, choose whether they show when it turns on, or choose whether Cursorless commands type at the cursor in an input box (typeAtCursor). The colors, shapes, size and height rows stay in Settings.",
    toRequest: (v, c) => {
      const row = {
        ...(c as HatsSettings),
        ...(v.enabled === undefined ? {} : { enabled: v.enabled as boolean }),
        ...(v.showOnStart === undefined ? {} : { showOnStart: v.showOnStart as boolean }),
      };
      return [
        v.typeAtCursor === undefined ? row : withTypeAtCursor(row, v.typeAtCursor as boolean),
      ];
    },
    readValue: (c) => ({
      enabled: (c as HatsSettings).enabled,
      showOnStart: (c as HatsSettings).showOnStart,
      typeAtCursor: typesAtCursor(c as HatsSettings),
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => {
      // i18n-exempt: served to the first mate, a model, never shown
      const said = [
        v.enabled === undefined ? null : `Cursorless hats ${v.enabled ? "on" : "off"}`,
        v.showOnStart === undefined
          ? null
          : `hats ${v.showOnStart ? "show" : "stay hidden"} when Cursorless turns on`,
        v.typeAtCursor === undefined
          ? null
          : `type at the cursor in input boxes ${v.typeAtCursor ? "on" : "off"}`,
      ].filter((line) => line !== null);
      // i18n-exempt: served to the first mate, a model, never shown
      return said.length > 0 ? said.join("; ") : "Cursorless hats unchanged";
    },
  },
} as const satisfies Record<string, ActionLine>;
