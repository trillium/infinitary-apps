import type { Scenario } from "../mockProvider";

/**
 * A reply that names a card by its id (docs/composer.md "The conversation"):
 * the captain's message carrying the marker has the first mate close with
 * words naming `cardIdReply.id`, which the spec sets from the card the first
 * mate raised earlier, and card-in-front, which names no card.
 */
export const CARD_ID_ASK = "which card holds the chart";
export const NOT_A_CARD = "card-in-front";

export const cardIdReply: Scenario & { id: string } = Object.assign(
  () =>
    ({ isFirstmate, wantsStream, latestUserTail, hasToolResults }) => {
      if (!isFirstmate || !wantsStream || !latestUserTail.includes(CARD_ID_ASK)) return undefined;
      return hasToolResults
        ? { text: `The chart is on ${cardIdReply.id}, and ${NOT_A_CARD} is only a phrase.` }
        : { calls: [{ name: "emote", args: { emote: "salute" } }] };
    },
  { id: "" },
);
