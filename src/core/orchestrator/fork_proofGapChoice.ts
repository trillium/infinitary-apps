import type { Card, CardAction, CardAnswer } from "@shared/cards";
import type { DecidedEntry } from "@shared/fork_decided";
import type { ValidationPermission } from "@shared/liveValidation";
import { recommendedAnswers } from "../pi/cardLint";

/**
 * The typed facts the app's answer to a proof-gap card reads (docs/fleet.md,
 * "Just handle it", "A proof-gap card"). The caller reads each from the
 * record; nothing here reads a card's words for meaning.
 */
export type ProofGapFacts = {
  /** The task is on Just handle it (`decisionCardsOf`). */
  handle: boolean;
  /** Its project is the captain's own and its work goes to no one else's (`ownProject`). */
  ownProject: boolean;
  /** Its rigor is Careful (`reviewed`): a Careful change keeps every question for the captain. */
  careful: boolean;
  /** An active work task that reads no strangers' words. */
  taskOpen: boolean;
  /** A yes the card's crewmate marked with `allows` names this card. */
  allowance: boolean;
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
 * accepts a gap is answered with it. Only a recorded gap request qualifies,
 * and it is the one request the card asks: a check approval runs a live
 * check, an effect reaches outside, and a checklist's ticks are the
 * captain's. The recommendation is the card's one default action, which must
 * be the very action its gap request binds, with every required question
 * answerable by a skip.
 */
export function proofGapChoice(card: Card, facts: ProofGapFacts): ProofGapChoice | undefined {
  if (card.author !== "crewmate" || !card.taskId || card.status !== "ready") return undefined;
  if (!facts.handle || !facts.ownProject || facts.careful || !facts.taskOpen) return undefined;
  if (facts.allowance || card.requiredActions !== undefined || card.designOnly) return undefined;
  if (card.attachment?.kind === "browser" && card.attachment.handoff) return undefined;
  if (
    card.actions.some((action) => action.effect || action.care || action.passes || action.sendDraft)
  )
    return undefined;
  const [gap, ...rest] = facts.asked;
  if (!gap || rest.length > 0 || gap.state !== "requested" || gap.request.kind !== "gap")
    return undefined;
  const defaults = card.actions.filter((action) => action.default === true);
  const action = defaults.length === 1 ? defaults[0] : undefined;
  if (!action || action.until || action.declines || gap.decision?.action !== action.id)
    return undefined;
  const answers = recommendedAnswers(card.body);
  if (!answers) return undefined;
  return { action, answers };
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
