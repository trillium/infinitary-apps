import {
  DECISION_REASON_ENGLISH,
  DECISION_REASONS,
  type DecisionReason,
} from "@shared/fork_decisionHandle";

/**
 * What a crewmate's card declares that makes it something other than a
 * decision: every one is a typed fact, never read from the card's words.
 */
export type DecisionCardFacts = {
  /** The card's actions, with the effect and passed hold each carries. */
  actions: readonly {
    effect?: unknown;
    care?: unknown;
    passes?: unknown;
    sendDraft?: unknown;
  }[];
  reason?: DecisionReason | undefined;
  /** A yes of the user's own it marks (`allows`), a kept write's standing yes, or a validation question. */
  consent: boolean;
  /** A browser hand-off waits on it. */
  handoff: boolean;
  /** A step only the user can do, a plan card's parts, or a card that continues or answers. */
  other: boolean;
};

/**
 * Whether a card is a decision: it offers choices and none of what makes it
 * a consent, a merge, a browser hand-off, a validation question, a plan or a
 * delivered answer, which need no reason under Just handle it.
 */
export function isDecisionCard(card: DecisionCardFacts): boolean {
  if (card.actions.length === 0 || card.consent || card.handoff || card.other) return false;
  return !card.actions.some(
    (action) => action.effect || action.care || action.passes || action.sendDraft,
  );
}

/** The refusal for a decision card under Just handle it that names no reason, or undefined when it holds. */
export function decisionReasonRefusal(card: DecisionCardFacts): string | undefined {
  if (!isDecisionCard(card) || card.reason) return undefined;
  const reasons = DECISION_REASONS.map(
    (reason) => `${reason} (${DECISION_REASON_ENGLISH[reason]})`,
  ).join("; ");
  // i18n-exempt: a refusal served to the crewmate, never shown to a person
  return `this task is set to Just handle it, so a decision card names why the choice is the user's: pass reason as one of ${reasons}. If none of them fits, the choice is routine: decide it yourself, record it with progress's decided entry (question, choice, why, how to change it) and go on without a card. A consent, merge, browser hand-off or validation card needs no reason.`;
}

// i18n-exempt: served to the crewmate, never shown to a person
export const BRIEF_HANDLE = `Make routine calls yourself instead of raising a card, and record each with progress's decided entry: question, choice, why, and how to change it (the user changes a call by replying in your Crewmate tab). A choice is the user's, and the only kind you raise on a decision card, for one of these reasons: ${DECISION_REASONS.map((reason) => `${reason} (${DECISION_REASON_ENGLISH[reason]})`).join("; ")}. Everything else is routine: how to build it, names, libraries, test layer, computer and model, fixing your own failures, a cheap reading of an unclear detail, splitting work, review findings with a clear fix, and approving your own plan inside the ask. Name the reason in the card's reason field; a decision card without one is refused, and a consent, merge, browser hand-off or validation card needs none. Foresee the harder choices and consents at the start and ask them together on one early card, asking ahead for each consent you foresee, then work without the user. When the user's reply in your conversation changes one of your calls, record the new choice with a decided entry under the same question, so the list shows it instead of the old call. Carry the whole list, which each decided note's answer hands back, in your final report as a Decided for you paragraph of lines, and in the change's story as a free section titled Decided for you: its card body holds the list in a details, and its pull request lines say the calls in public words, naming no app screen, tab or setting. A decision card with a reason waits for them with your recommended answers picked; the app chooses nothing for them, and its choice is never their consent.`;
