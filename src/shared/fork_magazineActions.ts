import { z } from "zod";
import type { ActionLine } from "./actions";
import type { Appearance } from "./preferences";
import { magazineColumnsValue } from "./settingValues";

/** The catalog line for Two columns on wide cards (docs/renderer.md, "Two columns on maximized cards"). */
export const magazineLines = {
  "magazine-columns": {
    fields: ["magazineColumns"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Two columns on wide cards (Settings, Appearance), when asked: on (the default) lays the body of a maximized card that reads as prose out in two balanced columns, with figures, tables, code and pictures crossing both; off keeps today's one centered column. It changes only how this window draws a card, never the card.",
    toRequest: (v, current) => [{ ...(current as Appearance), magazineColumns: v.on }],
    readValue: magazineColumnsValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `two columns on wide cards ${v.on ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;
