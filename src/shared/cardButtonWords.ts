import { z } from "zod";
import { mergeEffectOf } from "./cardEffects";
import { inLanguage } from "./i18n/current";
import { SOURCE_LANGUAGE } from "./i18n/languages";
import { MERGE_WORDS } from "./vocabulary";

/**
 * Pressing a card's button by saying its label (docs/talon-door.md, "Saying a
 * button's label"): the switch of Settings, Keyboard, what the window tells
 * Talon about the shown card, and the door's request for the press.
 */

/**
 * The switch's own saved row, `settings.cardButtonWords`. It is not a key of
 * the strict `settings.hats` row, where an older build reads an unknown key as
 * unreadable and resets the hat colors and shapes.
 */
export const cardButtonWordsSettingsSchema = z.strictObject({ enabled: z.boolean() });
export type CardButtonWordsSettings = z.infer<typeof cardButtonWordsSettingsSchema>;

/** On in every home; a person turns it off in Settings. */
export const DEFAULT_CARD_BUTTON_WORDS: CardButtonWordsSettings = { enabled: true };

/** A card's version as `infinitary-axi card show` prints it, so a redrawn card reads as another. */
export function cardVersion(card: {
  offerId?: string | undefined;
  lifecycleId?: string | undefined;
}): string {
  return `${card.offerId ?? ""}/${card.lifecycleId ?? ""}`;
}

/**
 * The short words for a card's merge button, whose label says how it merges
 * ("Merge the pull request"). A merge past the branch rules or past failed
 * checks takes its whole label, and so does "Send for review", which merges
 * nothing.
 */
export function shortWordsOf(action: { label: string; effect?: unknown }): string[] {
  if (!mergeEffectOf(action)) return [];
  const plain = () => [
    MERGE_WORDS["merge-pr"],
    MERGE_WORDS.land,
    MERGE_WORDS.batch,
    MERGE_WORDS.whenChecksPass,
    MERGE_WORDS.afterFixing,
    MERGE_WORDS.onceApproved,
  ];
  // The home worded the label in its own language, which this window may not share.
  return [...plain(), ...inLanguage(SOURCE_LANGUAGE, plain)].includes(action.label)
    ? ["merge"]
    : [];
}

/** What `talon-state.json` holds, read by `talon/infinitary_card_words.py`. */
export const talonStateSchema = z.strictObject({
  card: z.string().nullable(),
  version: z.string().nullable(),
  /** The footer buttons a press would act on now; `say` holds words that name one besides its label. */
  buttons: z.array(
    z.strictObject({ id: z.string(), label: z.string(), say: z.array(z.string()).optional() }),
  ),
  typing: z.boolean(),
  cardButtonWords: z.boolean(),
});
export type TalonState = z.infer<typeof talonStateSchema>;

/** The door's request for the press; `talon/infinitary_buttons.py` sends it. */
export const PRESS_CARD_BUTTON = "infinitary.pressCardButton";

export const pressCardButtonSchema = z.strictObject({
  card: z.string(),
  version: z.string(),
  button: z.string(),
});

// i18n-exempt: the answers of a Talon command, read where Talon shows them
export const PRESS_CARD_BUTTON_REFUSALS = {
  unreadable: "Infinitary could not read that button press",
  off: "Saying a card's button is turned off in Settings, Keyboard",
  otherCard: "Another card is in front now",
  changed: "The card changed since Talon read its buttons",
  missing: "The card no longer has that button",
  disabled: "That button is off right now",
  shared: "Two buttons on this card share that label",
  away: "No card is ready to press right now",
};
