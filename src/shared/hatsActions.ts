import { z } from "zod";
import type { ActionLine } from "./actions";
import type { CardButtonWordsSettings } from "./cardButtonWords";
import { type CheatsheetPage, cheatsheetPageSchema } from "./cursorlessCheatsheet";
import { type CursorlessEngineSettings, cursorlessEngineSchema } from "./cursorlessEngine";
import {
  DEFAULT_HAT_STABILITY,
  DEFAULT_HAT_WRITES,
  DEFAULT_NO_HINT_BOX,
  HAT_STABILITY_CHOICES,
  HAT_WRITES_ANSWERS,
  type HatsSettings,
  type HatWrites,
  NO_HINT_BOX_ANSWERS,
  type NoHintBox,
} from "./hats";
import type { Appearance } from "./preferences";
import { cursorlessCardCursorValue, hatsLineHeightValue } from "./settingValues";

// Each answer in words, so an Activity line stays within the 64 characters its title keeps whole.
// i18n-exempt: served to the first mate, a model, never shown
const NO_HINT_WORDS: Record<NoHintBox, string> = { name: "its name", tag: "a tag", bare: "no hat" };

/** The catalog lines for the Cursorless switch, Show hats at start, Hat stability, hats on empty boxes, the line height for hats, hats commands turning Cursorless on, Cursorless using the card cursor and the word separators (docs/hats.md). */
export const hatsLines = {
  hats: {
    fields: [
      "enabled",
      "showOnStart",
      "colors",
      "shapes",
      "sizeAdjustment",
      "verticalOffset",
      "stability",
    ],
    area: "general",
    tier: "asked",
    change: "inf:settings:hats:set",
    current: "inf:settings:hats:get",
    value: z
      .strictObject({
        enabled: z.boolean().optional(),
        showOnStart: z.boolean().optional(),
        stability: z.enum(HAT_STABILITY_CHOICES).optional(),
      })
      .refine(
        (v) => v.enabled !== undefined || v.showOnStart !== undefined || v.stability !== undefined,
        {
          // i18n-exempt: served to the first mate, a model, never shown
          message: "hats needs enabled, showOnStart or stability",
        },
      ),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn Cursorless hats (Settings, Keyboard) on or off, choose whether they show when it turns on, or set Hat stability: greedy (the default) gives the words nearest the cursor the best hats every time it moves, balanced keeps a hat unless a much better one is free, stable keeps every hat it can. The colors, shapes, size and height rows stay in Settings.",
    toRequest: (v, c) => [
      {
        ...(c as HatsSettings),
        ...(v.enabled === undefined ? {} : { enabled: v.enabled as boolean }),
        ...(v.showOnStart === undefined ? {} : { showOnStart: v.showOnStart as boolean }),
        ...(v.stability === undefined
          ? {}
          : { stability: v.stability as HatsSettings["stability"] }),
      },
    ],
    readValue: (c) => ({
      enabled: (c as HatsSettings).enabled,
      showOnStart: (c as HatsSettings).showOnStart,
      stability: (c as HatsSettings).stability ?? DEFAULT_HAT_STABILITY,
    }),
    // The trail passes the whole value read after the change, so the line names every part of it,
    // in the 64 characters an Activity line's title keeps whole (`TASK_TITLE_MAX`).
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) =>
      [
        `Cursorless hats ${v.enabled === false ? "off" : v.enabled ? "on" : "unchanged"}`,
        ...(v.showOnStart === undefined
          ? []
          : [v.showOnStart ? "shown at start" : "hidden at start"]),
        ...(v.stability === undefined ? [] : [`hat stability ${v.stability}`]),
      ].join(", "),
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
  // The hats row's three empty-box answers, which the store keeps in a row of its own
  // (docs/saved-data/fork_hats-empty-boxes.md).
  "hats-empty-boxes": {
    fields: ["emptyBoxes", "noHintBox", "hatWrites"],
    area: "general",
    tier: "asked",
    change: "inf:settings:hats:set",
    current: "inf:settings:hats:get",
    value: z
      .strictObject({
        on: z.boolean().optional(),
        noHintBox: z.enum(NO_HINT_BOX_ANSWERS).optional(),
        hatWrites: z.enum(HAT_WRITES_ANSWERS).optional(),
      })
      .refine((v) => v.on !== undefined || v.noHintBox !== undefined || v.hatWrites !== undefined, {
        // i18n-exempt: served to the first mate, a model, never shown
        message: "hats-empty-boxes needs on, noHintBox or hatWrites",
      }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Set hats on empty text boxes (Settings, Keyboard, Cursorless): on turns them on or off (on by default: an empty box in the window or a card wears one hat over its hint or its name, and taking that hat puts the cursor in the box); noHintBox is what a box with no hint shows, name (the default), tag or bare; hatWrites is where a spoken bring, chuck or change may write, message-boxes or every-box (the default).",
    toRequest: (v, c) => [
      {
        ...(c as HatsSettings),
        ...(v.on === undefined ? {} : { emptyBoxes: v.on as boolean }),
        ...(v.noHintBox === undefined ? {} : { noHintBox: v.noHintBox as NoHintBox }),
        ...(v.hatWrites === undefined ? {} : { hatWrites: v.hatWrites as HatWrites }),
      },
    ],
    readValue: (c) => ({
      on: (c as HatsSettings).emptyBoxes !== false,
      noHintBox: (c as HatsSettings).noHintBox ?? DEFAULT_NO_HINT_BOX,
      hatWrites: (c as HatsSettings).hatWrites ?? DEFAULT_HAT_WRITES,
    }),
    // The trail passes the whole value read after the change, so the line names every part.
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) =>
      `empty-box hats ${v.on ? "on" : "off"}, no hint: ${NO_HINT_WORDS[v.noHintBox as NoHintBox]}, writes in ${v.hatWrites === "every-box" ? "every box" : "message boxes"}`,
  },
  "cursorless-cheatsheet": {
    area: "general",
    tier: "asked",
    change: "inf:settings:cursorless-cheatsheet-page:set",
    current: "inf:settings:cursorless-cheatsheet-page:get",
    value: z.strictObject({ address: cheatsheetPageSchema.shape.address }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Set the Cursorless cheatsheet page (Settings, Keyboard, Cursorless): the http or https address of a page serving Cursorless's own cheatsheet, which Open Cursorless cheatsheet and Talon's \"cursorless cheat sheet\" open in the browser, or empty for none.",
    toRequest: (v) => [{ address: v.address as string }],
    readValue: (c) => ({ address: (c as CheatsheetPage).address }),
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) =>
      v.address
        ? `Cursorless cheatsheet page ${String(v.address)}`
        : "Cursorless cheatsheet page cleared",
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
  "hats-commands-turn-on": {
    fields: ["hatsCommandsTurnOn"],
    area: "general",
    tier: "asked",
    change: "inf:settings:cursorless-engine:set",
    current: "inf:settings:cursorless-engine:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Hats commands turn Cursorless on (Settings, Keyboard, Cursorless), when asked: on (the default) lets Show or hide hats and Turn line height for hats on or off run while Cursorless is off, and running one turns Cursorless on; off refuses both until Cursorless is on.",
    toRequest: (v, c) => [{ ...(c as CursorlessEngineSettings), hatsCommandsTurnOn: v.on }],
    readValue: (c) => ({ on: (c as CursorlessEngineSettings).hatsCommandsTurnOn !== false }),
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => (v.on ? "hats commands turn Cursorless on" : "hats commands leave Cursorless off"),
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
  "card-button-words": {
    area: "general",
    tier: "asked",
    change: "inf:settings:card-button-words:set",
    current: "inf:settings:card-button-words:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn saying a card button's label to Talon to press it (Settings, Keyboard) on or off.",
    toRequest: (v) => [{ enabled: v.enabled as boolean }],
    readValue: (c) => ({ enabled: (c as CardButtonWordsSettings).enabled }),
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `Saying a card's button ${v.enabled ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;
