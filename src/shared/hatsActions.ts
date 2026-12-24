import { z } from "zod";
import type { ActionLine } from "./actions";
import type { CheatsheetSettings } from "./cursorlessCheatsheet";
import { type CursorlessEngineSettings, cursorlessEngineSchema } from "./cursorlessEngine";
import type { HatsSettings } from "./hats";
import type { Appearance } from "./preferences";
import { cursorlessCardCursorValue, hatsLineHeightValue } from "./settingValues";

/** The catalog lines for the Cursorless switch, Show hats at start, the line height for hats, Cursorless using the card cursor and the word separators (docs/hats.md). */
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
  "cursorless-cheatsheet": {
    area: "general",
    tier: "asked",
    change: "inf:settings:cursorless-cheatsheet:set",
    current: "inf:settings:cursorless-cheatsheet:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn the Cursorless cheatsheet panel (Settings, Keyboard, Cursorless) on or off. It shows only while the Cursorless switch is on too.",
    toRequest: (v) => [{ enabled: v.enabled as boolean }],
    readValue: (c) => ({ enabled: (c as CheatsheetSettings).enabled }),
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `Cursorless cheatsheet panel ${v.enabled ? "on" : "off"}`,
  },
  "hats-line-height": {
    fields: ["hatsLineHeight"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Line height for hats (Settings, Keyboard, Cursorless), when asked: on (the default) spaces this window's lines apart while Cursorless hats show, so each hat sits above its word rather than over the line above; off keeps the window's own line spacing. It changes nothing while hats are hidden or Cursorless is off.",
    toRequest: (v, current) => [{ ...(current as Appearance), hatsLineHeight: v.on }],
    readValue: hatsLineHeightValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `line height for hats ${v.on ? "on" : "off"}`,
  },
  "cursorless-card-cursor": {
    fields: ["cursorlessCardCursor"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Cursorless uses the card cursor (Settings, Keyboard, Cursorless), when asked: on (the default) makes a Cursorless take, pre or post on the words of the shown card's body start that card's visual mode or cursor, so the preset's own keys carry on from them; off keeps a take as a plain page selection and pre and post refused on those words.",
    toRequest: (v, current) => [{ ...(current as Appearance), cursorlessCardCursor: v.on }],
    readValue: cursorlessCardCursorValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `Cursorless uses the card cursor ${v.on ? "on" : "off"}`,
  },
  "cursorless-engine": {
    area: "general",
    tier: "asked",
    change: "inf:settings:cursorless-engine:set",
    current: "inf:settings:cursorless-engine:get",
    value: z.strictObject({ wordSeparators: cursorlessEngineSchema.shape.wordSeparators }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Set Cursorless's word separators (Settings, Keyboard, Cursorless): single characters such as _ and -, which join words into one identifier under one hat, as VS Code's cursorless.wordSeparators.",
    toRequest: (v, c) => [
      { ...(c as CursorlessEngineSettings), wordSeparators: v.wordSeparators as string[] },
    ],
    readValue: (c) => ({ wordSeparators: (c as CursorlessEngineSettings).wordSeparators }),
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `Cursorless word separators ${(v.wordSeparators as string[]).join(" ") || "none"}`,
  },
} as const satisfies Record<string, ActionLine>;
