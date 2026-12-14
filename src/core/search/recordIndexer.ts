import type { AppDatabase } from "../storage/db";
import type { IndexedDoc, SearchIndex } from "./searchIndex";
import { visibleWords } from "./visibleWords";

/** Task events whose words are the captain's or the crewmate's own, never the host's or a served brief. */
// i18n-exempt: SQL, never shown to a person
const TASK_WORDS_EVENTS = `(kind = 'report' OR (actor = 'captain' AND kind IN ('steered', 'ask')))`;

type Fingerprint = { id: string; fp: string };

// i18n-exempt: SQL, never shown to a person
export const CARD_FINGERPRINTS = `
  SELECT c.id AS id,
    octet_length(c.title) || '|' || octet_length(c.body) || '|' || COALESCE(c.resolved_at, 0) || '|'
    || COALESCE(octet_length(c.answers_json), 0) || '|' || COALESCE(octet_length(c.ended_json), 0) || '|'
    || COALESCE(octet_length(c.chosen_action), 0) || '|' || COALESCE(c.task_id, '') || '|'
    || COALESCE(t.project_id, '') || '|' || COALESCE(m.n, 0) || '|' || COALESCE(m.last, 0) || '|'
    || COALESCE(r.n, 0) AS fp
  FROM cards c
  LEFT JOIN tasks t ON t.id = c.task_id
  LEFT JOIN (SELECT card_id, COUNT(*) AS n, MAX(id) AS last FROM card_messages GROUP BY card_id) m
    ON m.card_id = c.id
  LEFT JOIN (SELECT card_id, COUNT(*) AS n FROM card_revisions GROUP BY card_id) r
    ON r.card_id = c.id`;

// i18n-exempt: SQL, never shown to a person
export const TASK_FINGERPRINTS = `
  SELECT t.id AS id,
    t.status || '|' || COALESCE(t.updated_at, 0) || '|' || COALESCE(t.closed_at, 0) || '|'
    || octet_length(t.title) || '|' || COALESCE(octet_length(s.goal), 0) || '|'
    || COALESCE(octet_length(s.intent_json), 0) || '|' || COALESCE(octet_length(t.outcome_summary), 0)
    || '|' || COALESCE(t.project_id, '') || '|' || COALESCE(e.n, 0) || '|' || COALESCE(e.last, 0) AS fp
  FROM tasks t
  LEFT JOIN task_specifications s ON s.id = t.specification_id
  LEFT JOIN (SELECT task_id, COUNT(*) AS n, MAX(id) AS last FROM task_events
             WHERE ${TASK_WORDS_EVENTS} GROUP BY task_id) e ON e.task_id = t.id`;

type Work = { kind: "card" | "task"; id: string; fingerprint: string };

/**
 * Keeps the search index current with the record (docs/search.md): it reads
 * the record through the record process's own read-only connection and writes
 * only the search file. A pass compares each card's and task's fingerprint,
 * cheap lengths and counts that move whenever its words do, then reads and
 * indexes only the changed ones, in slices so other reads on this process are
 * never held for long.
 */
export class RecordIndexer {
  private seen: number | undefined;
  private queue: Work[] = [];

  constructor(
    private readonly record: AppDatabase,
    private readonly index: SearchIndex,
  ) {}

  /** True while the index still lacks a whole pass over the record. */
  get building(): boolean {
    return !this.index.complete || this.queue.length > 0;
  }

  /** Reads the record's fingerprints on the next step even when no other connection wrote to it. */
  invalidate(): void {
    this.seen = undefined;
  }

  /** Throws the index away; the next step rebuilds it from the record. */
  purge(): void {
    this.index.purge();
    this.queue = [];
    this.seen = undefined;
  }

  /** One slice of work, at most `budgetMs` long past its first row; whether more is waiting. */
  step(budgetMs: number): { more: boolean; building: boolean } {
    const version = this.record.pragma("data_version", { simple: true }) as number;
    if (version !== this.seen) {
      this.seen = version;
      this.plan();
    }
    const stop = Date.now() + budgetMs;
    this.index.transaction(() => {
      while (this.queue.length > 0 && Date.now() < stop) {
        const work = this.queue.pop();
        if (!work) break;
        const doc = work.kind === "card" ? this.card(work) : this.task(work);
        if (doc) this.index.put(doc);
        else this.index.remove(work.kind, work.id);
      }
    });
    if (this.queue.length === 0 && !this.index.complete) this.index.setComplete(true);
    return { more: this.queue.length > 0, building: this.building };
  }

  private plan(): void {
    const known = this.index.fingerprints();
    const live = new Set<string>();
    const queue: Work[] = [];
    const scan = (kind: "card" | "task", sql: string) => {
      for (const row of this.record.prepare(sql).all() as Fingerprint[]) {
        const name = `${kind}:${row.id}`;
        live.add(name);
        if (known.get(name) !== row.fp) queue.push({ kind, id: row.id, fingerprint: row.fp });
      }
    };
    scan("card", CARD_FINGERPRINTS);
    scan("task", TASK_FINGERPRINTS);
    // Newest last, so pop() indexes the newest first and a search is useful before the build ends.
    queue.sort((a, b) => this.stamp(a) - this.stamp(b));
    this.queue = queue;
    const gone = [...known.keys()].filter((name) => !live.has(name));
    if (gone.length > 0)
      this.index.transaction(() => {
        for (const name of gone) {
          const split = name.indexOf(":");
          this.index.remove(name.slice(0, split), name.slice(split + 1));
        }
      });
    if (queue.length > 0 && known.size === 0) this.index.setComplete(false);
  }

  private stamp(work: Work): number {
    const table = work.kind === "card" ? "cards" : "tasks";
    const row = this.record
      // i18n-exempt: SQL, never shown to a person
      .prepare(`SELECT created_at AS at FROM ${table} WHERE id = ?`)
      .get(work.id) as { at: number } | undefined;
    return row?.at ?? 0;
  }

  private card(work: Work): IndexedDoc | undefined {
    const row = this.record
      .prepare(
        // i18n-exempt: SQL, never shown to a person
        `SELECT c.id, c.title, c.body, c.created_at AS createdAt, c.resolved_at AS resolvedAt,
           c.chosen_action AS chosen, c.answers_json AS answers, c.ended_json AS ended,
           c.task_id AS taskId, t.key AS key, t.project_id AS projectId,
           (SELECT MAX(at) FROM card_messages WHERE card_id = c.id) AS lastMessage
         FROM cards c LEFT JOIN tasks t ON t.id = c.task_id WHERE c.id = ?`,
      )
      .get(work.id) as
      | {
          id: string;
          title: string;
          body: string;
          createdAt: number;
          resolvedAt: number | null;
          chosen: string | null;
          answers: string | null;
          ended: string | null;
          key: string | null;
          projectId: string | null;
          lastMessage: number | null;
        }
      | undefined;
    if (!row) return undefined;
    const messages = this.record
      .prepare(
        // i18n-exempt: SQL, never shown to a person
        "SELECT who, text, captain_text AS captain FROM card_messages WHERE card_id = ? ORDER BY id",
      )
      .all(row.id) as { who: string; text: string; captain: string | null }[];
    const closed = row.resolvedAt !== null || row.ended !== null;
    return {
      kind: "card",
      id: row.id,
      key: row.key,
      title: row.title,
      state: closed ? "closed" : "open",
      closed,
      projectId: row.projectId,
      at: Math.max(row.createdAt, row.resolvedAt ?? 0, row.lastMessage ?? 0),
      fingerprint: work.fingerprint,
      body: visibleWords(row.body),
      thread: messages.map((message) => message.captain ?? message.text).join("\n"),
      reports: "",
      ending: [row.chosen ?? "", ...answerWords(row.answers), ...endedWords(row.ended)].join("\n"),
    };
  }

  private task(work: Work): IndexedDoc | undefined {
    const row = this.record
      .prepare(
        // i18n-exempt: SQL, never shown to a person
        `SELECT t.id, t.key, t.title, t.status, t.project_id AS projectId, t.created_at AS createdAt,
           t.updated_at AS updatedAt, t.closed_at AS closedAt, t.outcome_summary AS summary,
           t.closed_reason AS reason, s.goal AS goal, s.intent_json AS intent
         FROM tasks t LEFT JOIN task_specifications s ON s.id = t.specification_id WHERE t.id = ?`,
      )
      .get(work.id) as
      | {
          id: string;
          key: string | null;
          title: string;
          status: string;
          projectId: string | null;
          createdAt: number;
          updatedAt: number | null;
          closedAt: number | null;
          summary: string | null;
          reason: string | null;
          goal: string | null;
          intent: string | null;
        }
      | undefined;
    if (!row) return undefined;
    const events = this.record
      .prepare(
        // i18n-exempt: SQL, never shown to a person
        `SELECT kind, COALESCE(captain_text, text) AS text FROM task_events
         WHERE task_id = ? AND ${TASK_WORDS_EVENTS} ORDER BY id`,
      )
      .all(row.id) as { kind: string; text: string }[];
    const closed = row.status === "done" || row.status === "dropped";
    return {
      kind: "task",
      id: row.id,
      key: row.key,
      title: row.title,
      state: row.status,
      closed,
      projectId: row.projectId,
      at: row.closedAt ?? row.updatedAt ?? row.createdAt,
      fingerprint: work.fingerprint,
      body: row.goal ?? "",
      thread: [
        userWords(row.intent),
        ...events.filter((e) => e.kind !== "report").map((e) => e.text),
      ]
        .filter(Boolean)
        .join("\n"),
      reports: events
        .filter((event) => event.kind === "report")
        .map((event) => event.text)
        .join("\n"),
      ending: [row.summary ?? "", row.reason ?? ""].filter(Boolean).join("\n"),
    };
  }
}

function userWords(intent: string | null): string {
  if (!intent) return "";
  try {
    const parsed = JSON.parse(intent) as { userWords?: unknown };
    return typeof parsed.userWords === "string" ? parsed.userWords : "";
  } catch {
    // A saved intent that is not JSON holds no words to find.
    return "";
  }
}

function answerWords(answers: string | null): string[] {
  if (!answers) return [];
  try {
    const parsed = JSON.parse(answers) as { values?: unknown; written?: unknown }[];
    return parsed.flatMap((answer) => [
      ...(Array.isArray(answer.values) ? answer.values.filter((v) => typeof v === "string") : []),
      ...(typeof answer.written === "string" ? [answer.written] : []),
    ]);
  } catch {
    return [];
  }
}

function endedWords(ended: string | null): string[] {
  if (!ended) return [];
  try {
    const parsed = JSON.parse(ended) as { reason?: unknown; line?: unknown };
    return [parsed.reason, parsed.line].filter(
      (value): value is string => typeof value === "string",
    );
  } catch {
    return [];
  }
}
