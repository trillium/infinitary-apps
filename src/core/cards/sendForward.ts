import type { SendForwardAnswer, SendForwardTarget, SentForward } from "@shared/cardSendForward";
import type { Card } from "@shared/cards";

/**
 * Sends an open card to the front of the other device (INA-174's plan;
 * docs/view.md, "Showing a card on the other device"). Stateless: it reads
 * the stage and the paired phones through `deps`, restores the card when
 * the captain put it aside, tells every surface, and for a phone also seals
 * a push at once, past the hold for someone at a computer, since the press
 * is the captain asking.
 */
export type SendForwardDeps = {
  cards: {
    shown: (id: string) => Card | undefined;
    showOpenCard: (id: string) => void;
  };
  /** How many phones or iPads are paired, whether or not they asked for pushes. */
  pairedPhones: () => number;
  /** How many paired phones or iPads are in reach of this computer now. */
  phonesInReach: () => number;
  /** How many paired phones or iPads asked for pushes; the sent push goes to them whatever the Notifications switch says. */
  pushTargets: () => number;
  /** Seals and posts the card to each phone that asked for pushes; answers how many. */
  pushToPhones: (card: Card) => number;
  /** Tells every surface (`inf:cards:sent-forward`). */
  tell: (sent: SentForward) => void;
};

export function sendForward(
  deps: SendForwardDeps,
  cardId: string,
  to: SendForwardTarget,
): SendForwardAnswer {
  const open = deps.cards.shown(cardId);
  if (!open || open.ended !== undefined) return { refusal: "not-open" };
  if (to === "phone") {
    if (deps.pairedPhones() === 0) return { refusal: "no-phone" };
    // A phone out of reach hears only the relay's push, which goes only to a phone that asked for pushes.
    if (deps.phonesInReach() === 0 && deps.pushTargets() === 0) return { refusal: "out-of-reach" };
  }
  // Put aside is the captain's own tidying: sending the card says they want it, so it comes back first. A card
  // already on the stage is left alone, since showing it would tell every window to focus it.
  if (open.minimized === true) deps.cards.showOpenCard(cardId);
  deps.tell({ cardId, to, from: to === "phone" ? "computer" : "phone" });
  const card = deps.cards.shown(cardId) ?? open;
  if (to !== "phone") return { phones: 0 };
  // A phone in reach is told over its own connection, so it counts as reached even when no push went out.
  return { phones: Math.max(deps.pushToPhones(card), deps.phonesInReach()) };
}
