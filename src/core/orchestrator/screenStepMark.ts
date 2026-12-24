import type { Card } from "@shared/cards";
import { hostScreenStep, type ScreenStepComputers } from "@shared/screenStep";

/**
 * The card as it is written with the mark the host reads from its own facts
 * (docs/card-authoring.md, "A card for the captain's screen"): a Secrets keep
 * or bring card, and a required step with a terminal command or a site. A
 * card those facts do not reach keeps the step its author declared, or the
 * one the browser hand-off set (`handoffScreenStep`), or none. Every card
 * write passes `CardEvidence.stamp`, which calls this, so no writer can
 * leave a card a mark the facts do not give it.
 */
export function withScreenStep(card: Card, computers: ScreenStepComputers | undefined): Card {
  const marked = hostScreenStep(
    { id: card.id, requiredActions: card.requiredActions },
    computers ?? { home: () => "" },
  );
  if (!marked || marked.where === "") return card;
  return { ...card, screenStep: marked };
}
