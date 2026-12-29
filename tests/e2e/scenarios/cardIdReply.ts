import { emoteMark } from "../../../src/core/orchestrator/emoteMarks";
import type { Scenario, ScenarioAnswer } from "../mockProvider";

/**
 * A reply that names a card by its id (docs/composer.md "The conversation"):
 * the captain's message carrying the marker has the first mate close with
 * words naming `cardIdTarget.id`, which the spec sets from the card the first
 * mate raised earlier, and card-in-front, which names no card.
 */
export const CARD_ID_ASK = "which card holds the chart";
export const NOT_A_CARD = "card-in-front";

export const cardIdTarget = { id: "" };

export const cardIdReply: Scenario =
  () =>
  ({ isFirstmate, wantsStream, latestUserTail }): ScenarioAnswer | undefined => {
    if (!isFirstmate || !wantsStream || !latestUserTail.includes(CARD_ID_ASK)) return undefined;
    // A reply of words alone is not taken as the answer to a captain message that asks for
    // something; the emote mark closes it the way the reminder journey's reply does.
    return {
      text: `The chart is on ${cardIdTarget.id}, and ${NOT_A_CARD} is only a phrase.\n${emoteMark("salute")}`,
    };
  };
