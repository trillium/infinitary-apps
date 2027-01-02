import { z } from "zod";

/**
 * Settings → Keyboard → Cursorless's word separators (docs/hats.md, "The
 * setting"): VS Code's `cursorless.wordSeparators` (cursorless-dev/cursorless
 * at 3c77c47, `packages/app-vscode/package.json`), which the window's copy of
 * the engine reads as its own configuration.
 *
 * Its own saved row, `settings.cursorlessEngine`, and never keys of the strict
 * `settings.hats` row: a build that does not know a key there reads the whole
 * row as unreadable and resets the hat colors and shapes to their defaults.
 * This row is not strict, so a key a later build adds is dropped here
 * instead of turning the row back to its defaults.
 */

/**
 * A separator is one character that is not a space, as VS Code's setting
 * describes them; the row's text is read a character at a time.
 */
const separator = z.string().regex(/^\S$/u);

export const cursorlessEngineSchema = z.object({
  wordSeparators: z.array(separator),
  /**
   * Whether Show or hide hats and Turn line height for hats on or off run
   * while Cursorless is off, and turn it on (docs/hats.md, "Hats commands turn
   * Cursorless on"). Missing means on. It sits here rather than in the strict
   * hats row for the reason above; the home keeps the saved answer when a save
   * leaves it out, as one from a build that does not know it does.
   */
  hatsCommandsTurnOn: z.boolean().optional(),
});
export type CursorlessEngineSettings = z.infer<typeof cursorlessEngineSchema>;

/** VS Code's default, kept as it is: `_` keeps `hello_world` one identifier under one hat. */
export const DEFAULT_CURSORLESS_ENGINE: CursorlessEngineSettings = {
  wordSeparators: ["_"],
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
