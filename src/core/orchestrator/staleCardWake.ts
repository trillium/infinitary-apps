import { type StaleFact, staleFactServed } from "@shared/staleCards";
import { appTool, seatTool } from "../axi/appToolWords";
import type { TypedWake } from "./wakes";

/**
 * The one wake to the author of a card the stale check ended
 * (docs/stale-cards.md): what moved and when, so it can show the card again
 * with what changed. Once per card and lifecycle: a card shown again under
 * its id is a new opening and may be ended again.
 */
export type CardNoLongerAppliesFacts = {
  kind: "card-no-longer-applies";
  lane: "crewmate" | "firstmate";
  card: string;
  title: string;
  about?: { id: string; title: string };
  fact: StaleFact;
  /** The captain had seen the card, so it stays on their stack as an ended card; otherwise it left the stack. */
  shown: boolean;
};

export function cardNoLongerAppliesWake(
  card: { id: string; title: string; lifecycleId?: string; seen?: boolean; minimized?: boolean },
  task: { id: string; title: string } | undefined,
  fact: StaleFact,
  lane: "crewmate" | "firstmate",
): TypedWake {
  return {
    facts: {
      kind: "card-no-longer-applies",
      lane,
      card: card.id,
      title: card.title,
      ...(task ? { about: { id: task.id, title: task.title } } : {}),
      fact,
      shown: card.seen === true && card.minimized !== true,
    },
    once: `card-no-longer-applies:${card.id}:${card.lifecycleId ?? ""}`,
  };
}

export function renderCardNoLongerApplies(facts: CardNoLongerAppliesFacts): string {
  const moved = staleFactServed(facts.fact);
  const where = facts.shown
    ? // i18n-exempt: served to the card's author, not shown to a person
      "The captain had seen it, so it stays on their stack as an ended card that says it no longer applies, with a Close and no buttons."
    : // i18n-exempt: served to the card's author, not shown to a person
      "The captain had not seen it, so it left their stack.";
  // i18n-exempt: served to the card's author, not shown to a person
  const ended = `The app ended your card ${facts.card} "${facts.title}" in place, since ${moved}. ${where} If the question still matters, show it again with what changed.`;
  if (facts.lane === "firstmate")
    return `[fm-op] ${ended} Revise it with ${seatTool("emit_card")} under the same id, or put up a new card.`;
  // i18n-exempt: served to the card's author, not shown to a person
  return `${ended} Call ${appTool("emit_card")} with the same id to show it again, or carry on if nothing is needed from the captain.`;
}
