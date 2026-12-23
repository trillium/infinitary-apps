import type { Card } from "@shared/cards";
import { taskKeysNamedIn } from "@shared/taskKeys";
import { cardConsents } from "../orchestrator/automaticChoice";
import type { CardDrafts } from "../orchestrator/cardDrafts";
import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import {
  STALE_DAY_MS,
  type StaleReads,
  type StaleTask,
  staleExempt,
  staleFactsOf,
} from "../orchestrator/staleCardFacts";
import { TICK_PERIOD_MS, type Ticker } from "../orchestrator/ticker";
import type { CardStore } from "../storage/cardStore";
import type { AppDatabase } from "../storage/db";
import { projectNamePartsIn } from "../storage/projectKeyNames";
import { StaleCardAsks } from "../storage/staleCardAsks";
import type { TaskService } from "../tasks/taskService";
import type { DecisionModels } from "./decisionModel";
import { StaleCardCheck } from "./staleCardCheck";

/** How far back the captain's words are kept in memory: longer than any card's wait is read. */
const WORDS_KEPT_MS = 7 * STALE_DAY_MS;

const newest = (times: number[]): number | undefined =>
  times.length > 0 ? Math.max(...times) : undefined;

/**
 * The stale card check at home (docs/stale-cards.md): reads the record's
 * facts for each open card on the ticker's cadence, asks the decision model
 * when one moved, and ends or marks the card through the card service.
 * Switched by the `stale-cards` decision use; with it off nothing is read
 * or asked.
 */
export function startStaleCards(options: {
  tasks: TaskService;
  cards: CardStore;
  supervisor: CrewSupervisor;
  models: DecisionModels;
  drafts: Pick<CardDrafts, "of">;
  ticker: Ticker;
  db: AppDatabase;
}) {
  const { tasks, cards, supervisor, models, drafts, ticker, db } = options;
  const stack = supervisor.cards;
  // Only each message's id and time are kept: the task a message is about is read when a pass asks,
  // since a message attaches to its task after it arrives.
  const words = new Map<string, number>();
  const keep = (ask: { id: string; at: number }) => words.set(ask.id, ask.at);
  let seeded = false;
  const seed = () => {
    if (seeded) return;
    seeded = true;
    for (const ask of tasks.capture.listAsks())
      if (ask.at > ticker.now() - WORDS_KEPT_MS) keep(ask);
  };
  const wordsSince = (since: number) => {
    for (const [id, at] of words) if (at <= ticker.now() - WORDS_KEPT_MS) words.delete(id);
    return [...words].filter(([, at]) => at > since);
  };

  // The project names of the pass being read, so a fact says dotfiles-204 as the captain's key setting would.
  let nameParts: ReadonlyMap<string, string> = new Map();
  const shownKey = (key: string) => {
    const at = key.lastIndexOf("-");
    const part = at > 0 ? nameParts.get(key.slice(0, at)) : undefined;
    return part ? `${part.toLowerCase()}${key.slice(at)}` : key;
  };
  const taskOf = (id: string | null | undefined): StaleTask | undefined => {
    const record = id ? tasks.get(id) : undefined;
    return record
      ? {
          id: record.id,
          key: shownKey(record.key),
          projectId: record.projectId,
          closedAt: record.closedAt,
          startedAt: record.startedAt,
        }
      : undefined;
  };
  const reads = (): StaleReads => {
    // One read of the captain's resolutions and of each task's newest card for the whole pass.
    const newestCards = new Map<string, Card | undefined>();
    nameParts = projectNamePartsIn(db);
    let resolved: ReturnType<typeof stack.captainResolutionHeadsSince> | undefined;
    const resolutionsSince = (since: number) => {
      resolved ??= stack.captainResolutionHeadsSince(since);
      return resolved.filter((head) => head.resolvedAt > since);
    };
    return {
      now: ticker.now(),
      task: (id) => taskOf(id),
      tasksNamedIn: (text) =>
        taskKeysNamedIn(text, nameParts).flatMap((key) => taskOf(tasks.byKey(key)?.id) ?? []),
      lastRevisionAt: (card) => stack.stale.lastRevisionAt(card),
      newerCardAt: (card, since) => {
        if (!card.taskId || card.author === "host") return undefined;
        const key = `${card.taskId}:${card.author}`;
        if (!newestCards.has(key))
          newestCards.set(key, cards.newestForTask(card.taskId, card.author));
        const newest = newestCards.get(key);
        return newest && newest.id !== card.id && newest.createdAt > since
          ? newest.createdAt
          : undefined;
      },
      // A pick of another card's own button on the same task: a dismissal or a note's Got it is not a choice.
      captainChoseAt: (card, _project, since) =>
        card.taskId === undefined
          ? undefined
          : newest(
              resolutionsSince(since)
                .filter(
                  (head) =>
                    head.cardId !== card.id &&
                    head.taskId === card.taskId &&
                    head.actions.some((action) => action.id === head.action),
                )
                .map((head) => head.resolvedAt),
            ),
      captainWroteAt: (card, project, since) =>
        newest(
          wordsSince(since)
            .filter(([id]) =>
              sameWork(card, project, tasks.capture.getAsk(id)?.taskId ?? undefined),
            )
            .map(([, at]) => at),
        ),
    };
  };
  function sameWork(card: Card, project: string | undefined, taskId: string | undefined) {
    if (!taskId) return false;
    if (taskId === card.taskId) return true;
    return project !== undefined && taskOf(taskId)?.projectId === project;
  }
  const holdsConsent = (card: Card) => {
    const kept = cardConsents(card.taskId ? tasks.get(card.taskId)?.delivery : undefined, card.id);
    return kept.allowance || kept.validationDecision;
  };

  const check = new StaleCardCheck({
    now: ticker.now,
    allowsUse: (id) => models.allowsUse(id),
    decide: (caller, state, questions, signal) => models.decide(caller, state, questions, signal),
    candidates: () => {
      seed();
      const read = reads();
      return stack.stale
        .open()
        .flatMap((card) =>
          staleExempt(card, holdsConsent) ? [] : [{ card, facts: staleFactsOf(card, read) }],
        );
    },
    typing: (cardId) => {
      const draft = drafts.of(cardId);
      return draft.words !== "" || draft.answers.length > 0 || draft.notes.length > 0;
    },
    current: (cardId) => stack.stale.get(cardId),
    end: (card, fact) => stack.stale.end(card, fact),
    mark: (card, fact) => stack.stale.mark(card, fact),
    wake: (card, fact) => supervisor.cardNoLongerApplies(card, fact),
    asks: new StaleCardAsks(db),
  });
  let stopped = false;
  const stops = [
    tasks.capture.onCaptainInput((ask) => keep(ask)),
    ticker.register("stale-cards", 2 * TICK_PERIOD_MS, () => {
      if (stopped) return;
      return check.run().catch(() => 0);
    }),
  ];
  return {
    check,
    stop: () => {
      stopped = true;
      for (const stop of stops) stop();
    },
  };
}
