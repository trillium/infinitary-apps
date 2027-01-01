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
export const BRIEF_HANDLE = `Make routine calls yourself instead of raising a card, and record each with progress's decided entry: question, choice, why, and how to change it. A choice is the user's, and the only kind you raise on a decision card, for one of these reasons: ${DECISION_REASONS.map((reason) => `${reason} (${DECISION_REASON_ENGLISH[reason]})`).join("; ")}. Everything else is routine: how to build it, names, libraries, test layer, computer and model, fixing your own failures, a cheap reading of an unclear detail, splitting work, review findings with a clear fix, and approving your own plan inside the ask. Name the reason in the card's reason field; a decision card without one is refused, and a consent, merge, browser hand-off or validation card needs none. When a validation card's recommended answer only accepts a proof gap, mark that answer as the card's one default: in the user's own projects, on a task that is not Careful, the app answers it for them and keeps a decided entry; a card whose answer would run a live check or use an account, real data, money, a secret, a device or a sign-in still waits, and so does a gap card for client work or real data, so name reason outside or captain-only on it. Foresee the harder choices and consents at the start and ask them together on one early card, asking ahead for each consent you foresee, then work without the user. A decision card with a reason waits for them with your recommended answers picked; the app chooses nothing for them, and its choice is never their consent.`;
