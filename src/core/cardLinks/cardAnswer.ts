import type { CardStore } from "../storage/cardStore";

/**
 * What a shared card's link says it was answered with (docs/card-links.md):
 * undefined while it is open, the chosen action's label once answered, and
 * nothing said for an answer whose action the card no longer names.
 */
export function cardAnsweredWith(
  cards: Pick<CardStore, "chosenAction" | "get">,
): (cardId: string) => { said?: string } | undefined {
  return (cardId) => {
    const action = cards.chosenAction(cardId);
    if (action === undefined) return undefined;
    const id = action.replace(/^host:/, "");
    const said = cards.get(cardId)?.actions.find((one) => one.id === id)?.label;
    return said ? { said } : {};
  };
}
