import type { Card, CardAction, CardAnswer } from "@shared/cards";
import type { DecidedEntry } from "@shared/fork_decided";
import type { ValidationPermission } from "@shared/liveValidation";
import { type AutomaticChoiceFacts, proposals } from "./automaticChoice";

/**
 * The typed facts the app's answer to a proof-gap card reads beside the
 * card-shape facts `proposals` reads (docs/fleet.md, "A proof-gap card").
 * The caller reads each from the record; nothing here reads a card's words
 * for meaning.
 */
export type ProofGapFacts = {
  /** Its project is the captain's own and its work goes to no one else's (`ownProject`). */
  ownProject: boolean;
  /** Its rigor is Careful (`reviewed`): a Careful change keeps every question for the captain. */
  careful: boolean;
  /** The task's recorded requests still waiting on this card's current offer. */
  asked: readonly Pick<ValidationPermission, "request" | "decision" | "state">[];
};

/** What the app takes on a proof-gap card: the action that accepts the gap and the answers beside it. */
export type ProofGapChoice = { action: CardAction; answers: CardAnswer[] };

/**
 * The app's answer to a crewmate's validation card, or undefined when it
 * waits for the captain. The captain's rule (the weekly decision-pattern
 * plan's `proofgap` answer): under Just handle it, in a project that is
 * theirs, on a task that is not Careful, a card whose recommended answer only
 * accepts a gap is answered with it. The card must pass the same card-shape
 * guards as any automatic choice (`proposals`), minus the validation
 * question that makes it a proof-gap card. Only a recorded gap request
 * qualifies, and it is the one request the card asks: a check approval runs a
 * live check, an effect reaches outside, and a checklist's ticks are the
 * captain's. A card that names a reason is a choice that is the captain's,
 * which is how a crewmate marks client work and real data that sit in the
 * captain's own account, so it waits.
 */
export function proofGapChoice(
  card: Card,
  cardFacts: AutomaticChoiceFacts,
  facts: ProofGapFacts,
): ProofGapChoice | undefined {
  if (cardFacts.setting.value !== "handle" || !facts.ownProject || facts.careful) return undefined;
  if (card.reason) return undefined;
  const [gap, ...rest] = facts.asked;
  if (!gap || rest.length > 0 || gap.state !== "requested" || gap.request.kind !== "gap")
    return undefined;
  const picked = proposals(card, { ...cardFacts, validationDecision: false });
  if (!picked || gap.decision?.action !== picked.action.id) return undefined;
  return picked;
}

/** The decided entry the task's timeline keeps for an answered proof-gap card. */
export function proofGapDecided(card: Pick<Card, "title">, action: CardAction): DecidedEntry {
  return {
    // i18n-exempt: a task-record entry read by agents and the captain's audit, in the fork's English
    question: `Accept a proof gap? ${card.title}`,
    choice: action.label,
    // i18n-exempt: as above
    why: "The crew recommended accepting the gap, the task is on Just handle it in your own project and is not Careful, and the answer runs no live check and uses no account, data, money, secret, device or sign-in.",
    // i18n-exempt: as above
    change:
      "Ask the first mate to run that check live, or set the task's Decision cards to Ask me so gap cards wait for you.",
  };
}
