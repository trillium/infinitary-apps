import { z } from "zod";
import * as m from "./i18n/messages.generated.ts";

/**
 * Who answers a crewmate's decision card in a repository (docs/fleet.md,
 * "Decision cards"): `ask`, the captain, as every card has always waited;
 * `recommend`, the card still waits for the captain, its recommended answers
 * already picked so one press of its default accepts them; `choose`, the app
 * takes the card's default action and every recommended answer at once and
 * shows a note saying so; `handle`, Just handle it, tells the crewmate to
 * make routine calls itself and bring only a choice that is the captain's,
 * naming its reason (`DECISION_REASONS`), and such a card waits as under
 * `recommend`. A card that carries a consent or an effect waits for the
 * captain, unpicked, in every setting (`automaticChoice`,
 * `src/core/orchestrator/automaticChoice.ts`).
 */
export const DECISION_CARDS = ["ask", "recommend", "choose", "handle"] as const;
export const decisionCardsSchema = z.enum(DECISION_CARDS);

/** What an automatic choice's `action` observation records: the value, whose it was and the repository. */
export const automaticChoiceRecordSchema = z.strictObject({
  setting: z.literal("choose"),
  source: z.enum(["task", "project"]),
  repoId: z.string(),
});
export type DecisionCards = z.infer<typeof decisionCardsSchema>;

/**
 * A saved value as a setting: an unknown or missing one reads `ask`, so a
 * newer home's value never chooses for an older reader (docs/saved-data-compatibility.md).
 */
export function decisionCardsOf(value: unknown): DecisionCards {
  const parsed = decisionCardsSchema.safeParse(value);
  return parsed.success ? parsed.data : "ask";
}

/**
 * The setting a task's cards follow, in the captain's order (their words on
 * the approved plan: "make sure this can be overriden at task level"): the
 * task's own setting, present in its live edits, else its repository's. A
 * task with no repository, or in the personal workspace, always asks, except
 * that its own Just handle it holds there too, unless it is a lesson or
 * reads strangers' words (`exempt`).
 */
export function decisionCardsFor(input: {
  /** The task's own setting; null or absent follows the repository. */
  task?: DecisionCards | null | undefined;
  /** The repository's; undefined when the task has none. */
  repo?: { kind?: string; decisionCards?: DecisionCards | undefined } | undefined;
  /** A lesson, or a task reading strangers' words: Just handle it never reaches it. */
  exempt?: boolean | undefined;
}): { value: DecisionCards; source: "task" | "project" } {
  if (!input.repo || input.repo.kind === "personal") {
    if (input.task != null && decisionCardsOf(input.task) === "handle" && !input.exempt)
      return { value: "handle", source: "task" };
    return { value: "ask", source: "project" };
  }
  if (input.task != null) {
    const own = decisionCardsOf(input.task);
    return { value: own === "handle" && input.exempt ? "ask" : own, source: "task" };
  }
  const value = decisionCardsOf(input.repo.decisionCards);
  return { value: value === "handle" && input.exempt ? "ask" : value, source: "project" };
}

/**
 * A task record's own setting: its live edit, where `null` is the captain
 * resetting it to the project, else the one it was started or filed with
 * (`shape.decision_cards_ask`, which a follow-up, a child and a review take
 * from the task that filed them).
 */
export function taskDecisionCards(record: {
  shape?: {
    policies?: { decisionCards?: DecisionCards | null };
    decision_cards_ask?: DecisionCards;
  } | null;
}): DecisionCards | undefined {
  const own = record.shape?.policies?.decisionCards;
  if (own === null) return undefined;
  if (own !== undefined) return decisionCardsOf(own);
  const asked = record.shape?.decision_cards_ask;
  return asked === undefined ? undefined : decisionCardsOf(asked);
}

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
 * its project is the captain's own, never one whose work goes to someone
 * else's (`contribution`). Failed checks and a Careful hold still stop a
 * merge where they always did: this changes who merges, never what must
 * have passed.
 */
export function handleMerges(
  record: Parameters<typeof taskDecisionCards>[0] & Parameters<typeof handleExempt>[0],
  repo?: { kind?: string; contribution?: unknown } | undefined,
): boolean {
  if (taskDecisionCards(record) !== "handle" || handleExempt(record)) return false;
  return repo?.kind !== "personal" && repo?.contribution === undefined;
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

/** The English a model reads for each value, in a tool's answer or a wake. */
// i18n-exempt: served to a model, which reads English; a person reads DECISION_CARDS_WORDS
export const DECISION_CARDS_ENGLISH: Record<DecisionCards, string> = {
  ask: "Ask me",
  recommend: "Recommend defaults",
  choose: "Decide automatically",
  handle: "Just handle it",
};

/** The words a person reads for the setting, in the process's language. */
export const DECISION_CARDS_WORDS = {
  get title() {
    return m.settingsProjectsDecisionCards();
  },
  label(value: DecisionCards): string {
    if (value === "handle") return m.settingsProjectsDecisionCardsHandle();
    if (value === "choose") return m.settingsProjectsDecisionCardsChoose();
    if (value === "recommend") return m.settingsProjectsDecisionCardsRecommend();
    return m.settingsProjectsDecisionCardsAsk();
  },
  /** What the row says under its name, by its value. */
  description(value: DecisionCards): string {
    if (value === "handle") return m.settingsProjectsDecisionCardsHandleDescription();
    if (value === "choose") return m.settingsProjectsDecisionCardsChooseDescription();
    if (value === "recommend") return m.settingsProjectsDecisionCardsRecommendDescription();
    return m.settingsProjectsDecisionCardsAskDescription();
  },
  /** The fixed line under every value: what always waits. */
  get consents() {
    return m.settingsProjectsDecisionCardsConsents();
  },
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
