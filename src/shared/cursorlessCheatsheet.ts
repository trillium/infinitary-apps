import { z } from "zod";

/**
 * The Cheatsheet panel switch of Settings → Keyboard → Cursorless
 * (docs/hats.md, "The cheatsheet"). Its own saved row, `settings.cursorlessCheatsheet`,
 * and never a key of the strict `settings.hats` row: a build that does not know
 * the key reads an unknown key there as unreadable and resets the hat colors
 * and shapes to their defaults. The panel shows while this switch and the
 * Cursorless switch are both on.
 */
export const cheatsheetSettingsSchema = z.strictObject({ enabled: z.boolean() });
export type CheatsheetSettings = z.infer<typeof cheatsheetSettingsSchema>;

/** On in every home; a person turns it off in Settings. */
export const DEFAULT_CHEATSHEET: CheatsheetSettings = { enabled: true };
