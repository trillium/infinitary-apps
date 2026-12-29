import type { Card } from "@shared/cards";
import { cardWords } from "@shared/cardWords";
import { mergeActionsOf } from "@shared/mergeHeld";
import type { StaleFact } from "@shared/staleCards";

export const STALE_DAY_MS = 24 * 60 * 60 * 1000;
/** How long before a card's last writing the captain's words about the same work still count against it. */
export const STALE_WORDS_BEFORE_MS = 6 * 60 * 60 * 1000;

/** A task as a card's facts read it: typed fields of the record, never its words. */
export type StaleTask = {
  id: string;
  key: string;
  projectId: string;
  closedAt: number | null;
  startedAt: number | null;
};

/**
 * What the record says about one card's surroundings (docs/stale-cards.md,
 * "The facts"). Every read is bounded by `since`, the card's last revision:
 * a fact older than the card's own words cannot overtake them.
 */
export type StaleReads = {
  now: number;
  task(id: string): StaleTask | undefined;
  /** The tasks a text names by key or by a project's name, as a body links them. */
  tasksNamedIn(text: string): StaleTask[];
  /** When the card's words were last written: its newest revision, else its first writing. */
  lastRevisionAt(card: Card): number;
  /** When its author showed a newer card on the same task, past `since`. */
  newerCardAt(card: Card, since: number): { at: number; detail?: string } | undefined;
  /** When the captain last chose one of another card's own buttons on the same task or project, past `since`, and that card's task. */
  captainChoseAt(
    card: Card,
    project: string | undefined,
    since: number,
  ): { at: number; task: string; detail?: string } | undefined;
  /** When the captain last wrote about the same task or project, past `since`. */
  captainWroteAt(
    card: Card,
    project: string | undefined,
    since: number,
  ): { at: number; detail?: string } | undefined;
};

/**
 * The cards the check never judges: the app's own, which hold facts only the
 * app can settle (merge cards, Secrets, consents, validation requests,
 * required-action steps, an allowance offer, a browser hand-off and any
 * button with an effect), a consent its crewmate goes on from, a card
 * waiting on its author's answer, and a note, which asks nothing.
 */
export function staleExempt(card: Card, holdsConsent: (card: Card) => boolean): boolean {
  // Any effect on a button is a consent ask (as `automaticChoice` reads it): only the captain's click answers it.
  const effects = card.actions.some(
    (action) => action.effect || action.care || action.passes || action.sendDraft,
  );
  return (
    effects ||
    (card.attachment?.kind === "browser" && Boolean(card.attachment.handoff)) ||
    card.author === "host" ||
    card.actions.length === 0 ||
    card.awaiting !== undefined ||
    card.continues === true ||
    card.requiredActions !== undefined ||
    card.risk !== undefined ||
    mergeActionsOf(card).length > 0 ||
    holdsConsent(card)
  );
}

/** Every fact that moved behind a card since its last revision, oldest first. */
export function staleFactsOf(card: Card, reads: StaleReads): StaleFact[] {
  const since = reads.lastRevisionAt(card);
  const facts: StaleFact[] = [];
  const own = card.taskId ? reads.task(card.taskId) : undefined;
  if (own?.closedAt != null) facts.push({ kind: "task-closed", at: own.closedAt });
  const newer = card.taskId ? reads.newerCardAt(card, since) : undefined;
  if (newer) facts.push({ kind: "newer-card", ...newer });
  const chose = reads.captainChoseAt(card, own?.projectId, since);
  if (chose) facts.push({ kind: "captain-chose", ...chose });
  // The person's words from hours before the card first showed count too: its author may have written it without them.
  const wrote = reads.captainWroteAt(card, own?.projectId, since - STALE_WORDS_BEFORE_MS);
  if (wrote) facts.push({ kind: "captain-wrote", ...wrote });
  for (const named of reads.tasksNamedIn(`${card.title}\n${cardWords(card.body)}`)) {
    if (named.id === card.taskId) continue;
    if (named.closedAt != null && named.closedAt > since)
      facts.push({ kind: "named-closed", at: named.closedAt, task: named.key });
    if (named.startedAt != null && named.startedAt > since)
      facts.push({ kind: "named-started", at: named.startedAt, task: named.key });
  }
  if (reads.now - since >= STALE_DAY_MS) facts.push({ kind: "day-passed", at: since });
  return facts.sort((a, b) => a.at - b.at);
}

/** What a pass remembers of the facts it asked about: a card is asked again only when this differs. */
export function staleFingerprint(facts: readonly StaleFact[]): string {
  return facts.map((fact) => `${fact.kind}:${fact.task ?? ""}:${fact.at}`).join("|");
}
