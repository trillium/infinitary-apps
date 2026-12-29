import { z } from "zod";
import { taskDecisionCards } from "./decisionCards.ts";
import * as m from "./i18n/messages.generated.ts";

// The fork's Just handle it (.capabilities/just-handle-it.md): what is the
// fork's own sits here so upstream's decisionCards.ts keeps a small hook.

/**
 * Whether Just handle it never reaches a task: a lesson or another task in
 * the personal workspace's own panels (intent kind "personal-ui", which a
 * spawn's `personal_ui` sets), or one reading words strangers can write.
 */
export function handleExempt(record: {
  intent?: { kind?: string } | null;
  shape?: { unsafe_data_reader?: boolean } | null;
}): boolean {
  return record.intent?.kind === "personal-ui" || Boolean(record.shape?.unsafe_data_reader);
}

/**
 * Whether Just handle it makes a task's autonomy read on (the plan's merge
 * answer "own"): the task takes it, no one has asked for it otherwise, and
 * its project is the captain's own: the host said the sign-in owns the
 * repository, or it is kept only on this computer, and its work goes to no
 * original project (`contribution`). A task with no repository has nothing to
 * merge. Failed checks and a Careful hold still stop a merge where they
 * always did: this changes who merges, never what must have passed.
 */
export function handleMerges(
  record: Parameters<typeof taskDecisionCards>[0] & Parameters<typeof handleExempt>[0],
  repo?: Parameters<typeof ownProject>[0],
): boolean {
  if (taskDecisionCards(record) !== "handle" || handleExempt(record)) return false;
  return ownProject(repo);
}

/**
 * Whether a project is the captain's own and its work goes to no one else's:
 * the host said the sign-in owns the repository, or it is kept only on this
 * computer, and its work goes to no original project (`contribution`).
 * Merging and the app's answer to a proof-gap card both stop where this is
 * false. It cannot tell client work kept in the captain's own account, so a
 * card on such work waits by naming a reason (`proofGapChoice`).
 */
export function ownProject(
  repo?:
    | {
        kind?: string;
        origin?: string | null;
        contribution?: { destination: string | null; fork: unknown } | null;
        contributionOwned?: boolean;
      }
    | undefined,
): boolean {
  if (!repo || repo.kind === "personal") return false;
  // Read here and not through `contributesUpstream` and `asksEachChange`: this
  // file is loaded by plain Node, which cannot follow their imports.
  const route = repo.contribution;
  if (route?.fork != null && (route.destination === "upstream" || route.destination === "ask"))
    return false;
  return repo.contributionOwned === true || repo.origin === null;
}

/**
 * The six reasons a choice is the captain's under Just handle it, the
 * closed list a decision card names in its `reason` field; every other
 * choice is routine and the crewmate makes and records it.
 */
export const DECISION_REASONS = [
  "captain-only",
  "outside",
  "irreversible",
  "changes-earlier",
  "beyond-ask",
  "no-clear-winner",
] as const;
export const decisionReasonSchema = z.enum(DECISION_REASONS);
export type DecisionReason = z.infer<typeof decisionReasonSchema>;

/** What each reason means, in the English a crewmate reads. */
// i18n-exempt: served to a model, which reads English; a person reads DECISION_REASON_WORDS
export const DECISION_REASON_ENGLISH: Record<DecisionReason, string> = {
  "captain-only":
    "only the user can give it: a sign-in, a secret, spending, signing, real data, a device in their hand, or a direction that says to ask",
  outside: "it goes outside the user's projects or upstream",
  irreversible: "it cannot be undone in one step",
  "changes-earlier": "it changes an earlier choice, a standing direction or the vision",
  "beyond-ask": "it goes beyond what the user asked for",
  "no-clear-winner": "two good answers with no clear winner",
};

/** The words a person reads for a decision card's reason, in the process's language. */
export const DECISION_REASON_WORDS = {
  get title() {
    return m.cardReasonTitle();
  },
  label(reason: DecisionReason): string {
    switch (reason) {
      case "captain-only":
        return m.cardReasonCaptainOnly();
      case "outside":
        return m.cardReasonOutside();
      case "irreversible":
        return m.cardReasonIrreversible();
      case "changes-earlier":
        return m.cardReasonChangesEarlier();
      case "beyond-ask":
        return m.cardReasonBeyondAsk();
      case "no-clear-winner":
        return m.cardReasonNoClearWinner();
    }
  },
};
