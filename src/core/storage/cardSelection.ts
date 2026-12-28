import { performance } from "node:perf_hooks";
import type { CardAuthor } from "@shared/cards";
import { cardWords } from "@shared/cardWords";
import type { ScreenStep } from "@shared/fork_screenStep";
import { type CardCondition, type CardFacts, meets } from "./cardFilter";
import { screenStepOf } from "./cardRowReaders";
import type { AppDatabase } from "./db";
import { prepared } from "./statements";

/** A card's place in the search's order: newest first, an ended card by its end and an open one by its raising. */
export type CardPosition = { at: number; id: string };

export type EndedCardRead = {
  condition: CardCondition;
  /** For a program limited to this project: its tasks' cards alone, and no sign of their threads. */
  projectId?: string;
  /** Only cards after this place, older than it. */
  after?: CardPosition;
  limit: number;
};
export type EndedCard = {
  id: string;
  title: string;
  from: CardAuthor;
  taskId?: string;
  created: number;
  ended: number;
  updated: number;
  offerId?: string;
  lifecycleId?: string;
  screenStep?: ScreenStep;
};
/** One slice: the cards it found, and where the next slice goes on, absent once every ended card was tested. */
export type EndedCards = { cards: EndedCard[]; next?: CardPosition };

type EndedRow = {
  id: string;
  task_id: string | null;
  title: string;
  created_at: number;
  resolved_at: number;
};

const ROWS_AT_A_TIME = 200;

/**
 * The record process also answers task starts, and a read that holds it past
 * its answer time ends it for everyone waiting, so a walk over a long
 * history stops after this long and goes on in another read.
 */
const SLICE_MS = 100;

/**
 * Ended cards that meet the condition, newest ended first, from `after` on:
 * at most `limit`, or as many as one slice reaches.
 */
export function selectEndedCards(
  db: AppDatabase,
  read: EndedCardRead,
  clock: () => number = () => performance.now(),
): EndedCards {
  // One snapshot, since the core may delete a card between the walk's read of it and the next one.
  return db.transaction(() => walk(db, read, clock))();
}

function walk(db: AppDatabase, read: EndedCardRead, clock: () => number): EndedCards {
  const until = clock() + SLICE_MS;
  const projects = new Map<string, string | undefined>();
  const projectOf = (taskId: string | null) => {
    if (taskId === null) return undefined;
    if (!projects.has(taskId)) projects.set(taskId, projectOfTask(db, taskId));
    return projects.get(taskId);
  };
  const cards: EndedCard[] = [];
  let next = read.after ?? { at: Number.MAX_SAFE_INTEGER, id: "" };
  for (;;) {
    // i18n-exempt: SQL, never shown to a person
    const rows = prepared(
      db,
      `SELECT id, task_id, title, created_at, resolved_at
       FROM cards WHERE resolved_at IS NOT NULL AND (resolved_at, id) < (?, ?)
       ORDER BY resolved_at DESC, id DESC LIMIT ?`,
    ).all(next.at, next.id, ROWS_AT_A_TIME) as EndedRow[];
    for (const row of rows) {
      next = { at: row.resolved_at, id: row.id };
      const floor = Math.max(row.created_at, row.resolved_at);
      let changed: number | undefined;
      let step: { read: ScreenStep | undefined } | undefined;
      const stepRead = () => {
        step ??= { read: screenStepOfCard(db, row.id) };
        return step.read;
      };
      const updated = () => {
        changed ??= cardUpdatedAt(db, row.id, floor, read.projectId === undefined);
        return changed;
      };
      const facts: CardFacts = {
        id: row.id,
        open: false,
        title: row.title,
        from: () => writtenOf(db, row.id).from,
        ...(row.task_id ? { taskId: row.task_id } : {}),
        created: row.created_at,
        ended: row.resolved_at,
        updated,
        words: () => endedWords(db, row.id),
        projectId: () => projectOf(row.task_id),
        screenStep: stepRead,
      };
      if (
        (read.projectId === undefined || facts.projectId() === read.projectId) &&
        meets(facts, read.condition)
      )
        cards.push({
          id: row.id,
          title: row.title,
          ...(row.task_id ? { taskId: row.task_id } : {}),
          created: row.created_at,
          ended: row.resolved_at,
          updated: updated(),
          ...writtenOf(db, row.id),
          ...(stepRead() ? { screenStep: stepRead() } : {}),
        });
      if (cards.length >= read.limit || clock() >= until) return { cards, next };
    }
    if (rows.length < ROWS_AT_A_TIME) return { cards };
  }
}

function screenStepOfCard(db: AppDatabase, id: string): ScreenStep | undefined {
  // i18n-exempt: SQL, never shown to a person
  const row = prepared(db, "SELECT screen_step_json FROM cards WHERE id = ?").get(id) as
    | { screen_step_json: string | null }
    | undefined;
  return row ? screenStepOf(row) : undefined;
}

/**
 * A card's author and version. They sit behind the body in its row, so they
 * are read only for a card that needs them: a condition on its author, or a
 * match.
 */
function writtenOf(
  db: AppDatabase,
  id: string,
): Pick<EndedCard, "from" | "offerId" | "lifecycleId"> {
  // i18n-exempt: SQL, never shown to a person
  const row = prepared(db, "SELECT author, offer_id, lifecycle_id FROM cards WHERE id = ?").get(
    id,
  ) as { author: CardAuthor; offer_id: string | null; lifecycle_id: string | null };
  return {
    from: row.author,
    ...(row.offer_id ? { offerId: row.offer_id } : {}),
    ...(row.lifecycle_id ? { lifecycleId: row.lifecycle_id } : {}),
  };
}

function projectOfTask(db: AppDatabase, taskId: string): string | undefined {
  // i18n-exempt: SQL, never shown to a person
  const row = prepared(db, "SELECT project_id FROM tasks WHERE id = ?").get(taskId) as
    | { project_id: string | null }
    | undefined;
  return row?.project_id ?? undefined;
}

function endedWords(db: AppDatabase, id: string): string {
  // i18n-exempt: SQL, never shown to a person
  const row = prepared(db, "SELECT body FROM cards WHERE id = ?").get(id) as
    | { body: string }
    | undefined;
  return row ? cardWords(row.body) : "";
}

/**
 * When a card last changed: its newest version, press or end on the record,
 * and with `thread` the newest line of its thread, which a program limited
 * to one project never reads, so not even when one was written. Someone
 * seeing it changes nothing, so the sightings are left out.
 */
export function cardUpdatedAt(db: AppDatabase, id: string, floor: number, thread: boolean): number {
  // i18n-exempt: SQL, never shown to a person
  const observed = prepared(
    db,
    "SELECT MAX(recorded_at) AS at FROM card_observations WHERE card_id = ? AND kind IN ('offer', 'action', 'exit')",
  ).get(id) as { at: number | null };
  const changed = Math.max(floor, observed.at ?? 0);
  if (!thread) return changed;
  // i18n-exempt: SQL, never shown to a person
  const said = prepared(db, "SELECT MAX(at) AS at FROM card_messages WHERE card_id = ?").get(
    id,
  ) as { at: number | null };
  return Math.max(changed, said.at ?? 0);
}

/** The cards a task's timeline names, raised or resolved: the first mate's card about it is filed under no task. */
export function cardsNamedByTask(db: AppDatabase, taskId: string): string[] {
  // i18n-exempt: SQL, never shown to a person
  return (
    prepared(
      db,
      "SELECT ref FROM task_events WHERE task_id = ? AND kind IN ('card_raised', 'card_resolved') AND ref IS NOT NULL",
    ).all(taskId) as { ref: string }[]
  ).map((row) => row.ref);
}
