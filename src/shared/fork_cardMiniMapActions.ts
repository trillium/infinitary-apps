import { z } from "zod";
import type { ActionLine } from "./actions";
import type { Appearance } from "./preferences";
import { cardMiniMapValue, cardMiniMapWidensValue } from "./settingValues";

/** The catalog lines for Settings, Appearance, Card mini-map and its widening (docs/renderer.md, "The card mini-map"). */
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
  "card-mini-map-widens": {
    fields: ["cardMiniMapWidens"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Grow wide cards to fit the mini-map (Settings, Appearance), when asked: on (the default) lets a card at the Wide size grow from 800 to 920 px while Card mini-map is on, as the window allows, so the map sits beside a body of the usual width and figures draw at full size; off keeps the card at 800 px and narrows its body beside the map, so a full-width figure draws at about 85%. It changes only how this window draws cards, never any card.",
    toRequest: (v, current) => [{ ...(current as Appearance), cardMiniMapWidens: v.on }],
    readValue: cardMiniMapWidensValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) =>
      `wide cards ${v.on ? "grow to fit the mini-map" : "stay 800 px beside the mini-map"}`,
  },
} as const satisfies Record<string, ActionLine>;
