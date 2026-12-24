import { z } from "zod";
import type { ActionLine } from "./actions";

/**
 * Line enders (docs/composer.md, "Line enders"): a word that, last in a
 * message box, sends what stands before it. Saved in its own row,
 * `settings.lineEnders`.
 */

/** A word is one run of letters, digits and apostrophes, so matching is by whole word. */
const WORD = /^[\p{L}\p{M}\p{N}'’]+$/u;

const wordSchema = z.string().regex(WORD);

export const lineEnderSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  words: z.array(wordSchema),
});
export type LineEnderSettings = z.infer<typeof lineEnderSettingsSchema>;

/** On in every home, with the captain's own words. */
export const DEFAULT_LINE_ENDERS: LineEnderSettings = {
  enabled: true,
  words: ["bravely", "beverly", "gravely", "briefly", "lap"],
};

/** How long the box stays tinted before the word goes and the rest is sent. */
export const LINE_ENDER_WAIT_MS = 1000;

const fold = (word: string) => word.toLowerCase().replaceAll("’", "'");

/** The words a person typed into the list, split at commas and spaces; what is not one word is left out. */
export function lineEnderWords(typed: string): string[] {
  const words = typed
    .split(/[\s,;]+/)
    .map((word) => fold(word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")))
    .filter((word) => wordSchema.safeParse(word).success);
  return [...new Set(words)];
}

/**
 * The last word of `text`, and the sentence punctuation after it. What
 * stands before the word must be a space or a joiner: a hyphen, slash, dot
 * or underscore makes it part of a longer word ("over-lap", "notes.lap").
 */
const LAST_WORD = /(?<=^|[\s,;:!?("“‘–—])[\p{L}\p{M}\p{N}'’]+(?=[\s.,;:!?…–—-]*$)/u;

export type LineEnderMatch = {
  /** The text that sends: without the word and the joiner that led into it; may be empty. */
  rest: string;
  /** The text up to the end of the word, which names one ender in one place. */
  through: string;
};

/**
 * Drops the joiner left in front of the word ("status, " becomes "status.")
 * and the space, as SayType's LineEnder does. Line breaks inside stay.
 */
function tidy(text: string): string {
  const trimmed = text.trimEnd();
  if (!/[,;:\-–—]$/.test(trimmed)) return trimmed;
  const bare = trimmed.replace(/[\s,;:\-–—]+$/, "");
  return !bare || /[.!?…]$/.test(bare) ? bare : `${bare}.`;
}

/** The line ender `text` ends with, or null. */
export function matchLineEnder(text: string, words: readonly string[]): LineEnderMatch | null {
  const found = LAST_WORD.exec(text);
  if (!found || !words.some((word) => fold(word) === fold(found[0]))) return null;
  return {
    rest: tidy(text.slice(0, found.index)),
    through: text.slice(0, found.index + found[0].length),
  };
}

/** The catalog line for Settings → Keyboard → Line enders. */
export const lineEnderLines = {
  "line-enders": {
    area: "general",
    tier: "asked",
    change: "inf:settings:line-enders:set",
    current: "inf:settings:line-enders:get",
    value: z
      .strictObject({
        enabled: z.boolean().optional(),
        words: z.array(wordSchema).optional(),
      })
      .refine((v) => v.enabled !== undefined || v.words !== undefined, {
        // i18n-exempt: served to the first mate, a model, never shown
        message: "line-enders needs enabled or words",
      }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Line enders (Settings, Keyboard): on (the default), a message box that ends with one of the words waits one second, drops the word and sends the rest. enabled turns it on or off; words replaces the whole list, each entry one word.",
    toRequest: (v, current) => [
      {
        ...(current as LineEnderSettings),
        ...(v.enabled === undefined ? {} : { enabled: v.enabled as boolean }),
        ...(v.words === undefined ? {} : { words: v.words as string[] }),
      },
    ],
    readValue: (c) => c as LineEnderSettings,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) =>
      v.enabled === false
        ? "line enders off"
        : v.enabled
          ? "line enders on"
          : "line ender words saved",
  },
} as const satisfies Record<string, ActionLine>;
