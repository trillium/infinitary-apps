import { z } from "zod";

/**
 * Clicking what a hat names when it is said alone (docs/talon-door.md, "Saying
 * a hat alone"): the switch of Settings, Keyboard, Cursorless, and the door's
 * request for the click.
 */

/**
 * The switch's own saved row, `settings.cursorlessBareHat`. It is not a key of
 * the strict `settings.hats` row, where an older build reads an unknown key as
 * unreadable and resets the hat colors and shapes.
 */
export const bareHatSettingsSchema = z.strictObject({ enabled: z.boolean() });
export type BareHatSettings = z.infer<typeof bareHatSettingsSchema>;

/** On in every home; a person turns it off in Settings. */
export const DEFAULT_BARE_HAT: BareHatSettings = { enabled: true };

/** The door's request for the click; `talon/fork_infinitary_bare_hat.py` sends it. */
export const CLICK_HAT = "infinitary.clickHat";

/** The hat said alone, as cursorless-talon's `cursorless_decorated_symbol` names it. */
export const clickHatSchema = z.strictObject({
  target: z.strictObject({
    type: z.literal("primitive"),
    mark: z.strictObject({
      type: z.literal("decoratedSymbol"),
      symbolColor: z.string(),
      character: z.string().min(1),
    }),
  }),
});
export type ClickHat = z.infer<typeof clickHatSchema>;

/** What the window answers: the control was pressed, or no control holds the word and Talon types the key. */
export type ClickHatValue = { pressed: true } | { type: string };

// i18n-exempt: the answers of a Talon command, read where Talon shows them
export const CLICK_HAT_REFUSALS = {
  unreadable: "Infinitary could not read that hat",
  off: "Saying a hat alone is turned off in Settings, Keyboard, Cursorless",
};
