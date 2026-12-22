import { z } from "zod";

/**
 * Settings → Keyboard → Cursorless's word separators and hat stability
 * (docs/hats.md, "The setting"): VS Code's `cursorless.wordSeparators` and
 * `cursorless.experimental.hatStability` (cursorless-dev/cursorless at
 * 3c77c47, `packages/app-vscode/package.json`), which the window's copy of
 * the engine reads as its own configuration.
 *
 * Its own saved row, `settings.cursorlessEngine`, and never keys of the strict
 * `settings.hats` row: a build that does not know a key there reads the whole
 * row as unreadable and resets the hat colors and shapes to their defaults.
 * This row is not strict, so a key a later build adds is dropped here
 * instead of turning the row back to its defaults.
 */

/** Cursorless's three stabilities, in its own order: how readily a hat moves to a word nearer the cursor. */
export const HAT_STABILITIES = ["greedy", "balanced", "stable"] as const;
export type HatStabilityName = (typeof HAT_STABILITIES)[number];

/**
 * A separator is one character that is not a space, as VS Code's setting
 * describes them; the row's text is read a character at a time.
 */
const separator = z.string().regex(/^\S$/u);

export const cursorlessEngineSchema = z.object({
  wordSeparators: z.array(separator),
  hatStability: z.enum(HAT_STABILITIES),
});
export type CursorlessEngineSettings = z.infer<typeof cursorlessEngineSchema>;

/** VS Code's defaults, kept as they are: `_` keeps `hello_world` one identifier under one hat, and balanced stability. */
export const DEFAULT_CURSORLESS_ENGINE: CursorlessEngineSettings = {
  wordSeparators: ["_"],
  hatStability: "balanced",
};

/** The Word separators row's text: each separator, with a space between them. */
export function separatorsText(separators: readonly string[]): string {
  return separators.join(" ");
}

/**
 * The separators a person typed in the row: each character that is not a
 * space, once, in the order typed, so `_-` and `_ -` both read as `_` and `-`.
 */
export function separatorsFrom(text: string): string[] {
  return [...new Set([...text].filter((char) => !/\s/u.test(char)))];
}
