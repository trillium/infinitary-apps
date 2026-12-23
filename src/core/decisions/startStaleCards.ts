import type { Card } from "@shared/cards";
import type { CardDrafts } from "../orchestrator/cardDrafts";
import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import {
  type StaleReads,
  type StaleTask,
  STALE_DAY_MS,
  staleExempt,
  staleFactsOf,
} from "../orchestrator/staleCardFacts";
import { TICK_PERIOD_MS, type Ticker } from "../orchestrator/ticker";
import type { CardStore } from "../storage/cardStore";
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
}) {
  const { tasks, cards, supervisor, models, drafts, ticker } = options;
  const stack = supervisor.cards;
  const words: { at: number; taskId: string | null }[] = [];
  const keep = (ask: { at: number; taskId: string | null; hintTaskId: string | null }) =>
    words.push({ at: ask.at, taskId: ask.taskId ?? ask.hintTaskId });
  for (const ask of tasks.capture.listAsks())
    if (ask.at > ticker.now() - WORDS_KEPT_MS) keep(ask);

  const taskOf = (id: string | null | undefined): StaleTask | undefined => {
    const record = id ? tasks.get(id) : undefined;
    return record
      ? {
          id: record.id,
          key: record.key,
          projectId: record.projectId,
          closedAt: record.closedAt,
          startedAt: record.startedAt,
        }
      : undefined;
  };
  const reads = (): StaleReads => ({
    now: ticker.now(),
    task: (id) => taskOf(id),
    taskByKey: (key) => taskOf(tasks.byKey(key)?.id),
    lastRevisionAt: (card) => stack.stale.lastRevisionAt(card),
    newerCardAt: (card, since) => {
      if (!card.taskId || card.author === "host") return undefined;
      const newest = cards.newestForTask(card.taskId, card.author);
      return newest && newest.id !== card.id && newest.createdAt > since
        ? newest.createdAt
        : undefined;
    },
    captainChoseAt: (card, project, since) =>
      newest(
        stack
          .captainResolutionHeadsSince(since)
          .filter((head) => head.cardId !== card.id && sameWork(card, project, head.taskId))
          .map((head) => head.resolvedAt),
      ),
    captainWroteAt: (card, project, since) =>
      newest(
        words
          .filter((word) => word.at > since && sameWork(card, project, word.taskId ?? undefined))
          .map((word) => word.at),
      ),
  });
  function sameWork(card: Card, project: string | undefined, taskId: string | undefined) {
    if (!taskId) return false;
    if (taskId === card.taskId) return true;
    return project !== undefined && taskOf(taskId)?.projectId === project;
  }
  const isValidationCard = (card: Card) =>
    card.taskId !== undefined &&
    (tasks
      .get(card.taskId)
      ?.delivery?.liveValidation?.permissions.some((item) => item.decision?.card === card.id) ??
      false);

  const check = new StaleCardCheck({
    now: ticker.now,
    allowsUse: (id) => models.allowsUse(id),
    decide: (caller, state, questions, signal) => models.decide(caller, state, questions, signal),
    candidates: () => {
      const read = reads();
      return stack.stale.open().flatMap((card) =>
        staleExempt(card, isValidationCard)
          ? []
          : [{ card, facts: staleFactsOf(card, read) }],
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
