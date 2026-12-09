import type { Scenario } from "../mockProvider";

/**
 * Two turns that act on cards (FORK-17's piece 1, docs/composer.md "The
 * conversation"): the first shows one note, and the second shows two cards
 * at once and answers in words, so the Conversation holds a reply with one
 * card under it and a reply with two.
 */
export const ONE_CARD_ASK = "remind me to check usage on Friday";
export const ONE_CARD_TITLE = "Your usage reminder";
export const ONE_CARD_REPLY = "Done. The reminder is on a card.";

export const TWO_CARDS_ASK = "show me two ways to chart my backlog";
export const FIRST_CHART_TITLE = "A weekly backlog chart";
export const SECOND_CHART_TITLE = "A monthly backlog chart";
export const TWO_CARDS_REPLY = "I put both ways on cards for you to compare.";

export const replyCardTiles: Scenario =
  () =>
  ({ isFirstmate, wantsStream, latestUserTail, hasToolResults }) => {
    if (!isFirstmate || !wantsStream) return undefined;
    if (latestUserTail.includes(ONE_CARD_ASK)) {
      return hasToolResults
        ? { text: ONE_CARD_REPLY }
        : {
            calls: [
              {
                name: "emit_card",
                args: {
                  title: ONE_CARD_TITLE,
                  body: "<p>Friday at 9 in the morning.</p>",
                },
              },
            ],
          };
    }
    if (latestUserTail.includes(TWO_CARDS_ASK)) {
      return hasToolResults
        ? { text: TWO_CARDS_REPLY }
        : {
            calls: [
              {
                name: "emit_card",
                args: {
                  title: FIRST_CHART_TITLE,
                  body: "<p>One row for each week of the quarter.</p>",
                },
              },
              {
                name: "emit_card",
                args: {
                  title: SECOND_CHART_TITLE,
                  body: "<p>One row for each month of the year.</p>",
                },
              },
            ],
          };
    }
    return undefined;
  };
