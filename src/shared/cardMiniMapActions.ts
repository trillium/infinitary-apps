import { z } from "zod";
import type { ActionLine } from "./actions";
import type { Appearance } from "./preferences";
import { cardMiniMapValue } from "./settingValues";

/** The catalog line for Settings, Appearance, Card mini-map (docs/renderer.md, "The card mini-map"). */
export const cardMiniMapLines = {
  "card-mini-map": {
    fields: ["cardMiniMap"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Card mini-map (Settings, Appearance), when asked: on (the default) pins a small drawing of a wide card's whole body at the body's right, with a box over the part in view and the body's section names to press; off gives the body its full width back. It changes only how this window draws cards, never any card.",
    toRequest: (v, current) => [{ ...(current as Appearance), cardMiniMap: v.on }],
    readValue: cardMiniMapValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `card mini-map ${v.on ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;
