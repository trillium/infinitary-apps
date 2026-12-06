import type { ChangePresentation } from "@shared/changePresentation";
import { LIVE_VALIDATION_WORDS } from "@shared/liveValidation";
import { loopbackInBody, loopbackInValue } from "../pi/cardLint";

/**
 * The merge card is refused later for a loopback name in the words it draws,
 * so a story and its validation record are refused as they are prepared,
 * naming the field that holds it; the drawn card is the backstop.
 */
export function storyLoopbackRefusal(
  story: ChangePresentation,
  cardBody: string,
): string | undefined {
  const { destination: _where, liveValidation, ...storyWords } = story;
  // i18n-exempt: names the places in a refusal served to the agent, never shown to a person
  const places = { story: "the story", record: "the validation record", card: "the merge card" };
  return (
    loopbackInValue(storyWords, places.story, "story") ??
    loopbackInValue(
      liveValidation && {
        // The accepted reason is drawn only for a no-surface run; for any
        // other the reviewer's words are never on the card.
        reason:
          liveValidation.label === LIVE_VALIDATION_WORDS.noSurface
            ? liveValidation.reason
            : undefined,
        rows: liveValidation.rows.map((row) => ({ action: row.action, reason: row.reason })),
      },
      places.record,
      "story",
    ) ??
    loopbackInBody(cardBody, places.card, "story")
  );
}
