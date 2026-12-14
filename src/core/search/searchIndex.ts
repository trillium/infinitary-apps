import { mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import {
  SEARCH_SNIPPET_MAX,
  type SearchKind,
  type SearchPlace,
  type SearchState,
} from "@shared/search";
import Database from "better-sqlite3";
import { searchTerms } from "../knowledge/search";

/** Moves when the index's tables change; an index of another format is deleted and rebuilt. */
export const SEARCH_INDEX_FORMAT = 1;

/** The words one card or task is indexed under. */
export type IndexedDoc = {
  kind: Extract<SearchKind, "card" | "task">;
  id: string;
  key: string | null;
  title: string;
  /** A card: open or closed. A task: open, active, done or dropped. */
  state: string;
  closed: boolean;
  projectId: string | null;
  at: number;
  /** What changed it last, so the indexer reads a record only when this moved. */
  fingerprint: string;
  body: string;
  thread: string;
  reports: string;
  ending: string;
};

export type IndexHit = {
  kind: "card" | "task";
  id: string;
  key: string | null;
  title: string;
  state: string;
  projectId: string | null;
  at: number;
  titleHit: boolean;
  where: SearchPlace;
  snippet: string;
};

export type IndexQuery = {
  words: string;
  kinds?: readonly SearchKind[];
  state?: SearchState;
  projectId?: string;
  since?: number;
  until?: number;
  /** How many best rows to read: the offset plus the page. */
  window: number;
  /**
   * The row position from which a row's matching place and snippet are worked
   * out (each costs several queries); earlier rows keep an empty snippet. A
   * caller that shows only a later page, or no snippet, names where it starts.
   */
  textFrom?: number;
};

const COLUMNS = ["title", "key", "body", "thread", "reports", "ending"] as const;
/** The most characters of one column indexed, so one huge report cannot swell the file. */
const COLUMN_LIMIT = 200_000;
const KEY_WORD = /^[a-z][a-z0-9]*-\d+$/i;

/**
 * The match a search's words become: each plain word whole (with English
 * word forms), a number and a task key as the phrase it is written as, all required.
 * Null when the words name nothing to search.
 */
export function matchFor(words: string): string | null {
  const keys = (words.match(/[\p{L}\p{N}]+-\d+/gu) ?? []).filter((word) => KEY_WORD.test(word));
  const rest = words.replace(/[\p{L}\p{N}]+-\d+/gu, " ");
  // The knowledge index's word rule drops a number; a search for "13 days" needs the 13.
  const numbers = [...new Set(rest.match(/(?<![\p{L}\p{N}])\d{2,}(?![\p{L}\p{N}])/gu) ?? [])];
  const terms = [...searchTerms(rest), ...numbers].slice(0, 16);
  const phrases = [
    ...keys.map((key) => `"${key.toLowerCase().replace("-", " ")}"`),
    ...terms.map((term) => `"${term}"`),
  ];
  return phrases.length > 0 ? phrases.join(" AND ") : null;
}

/**
 * The search's own file beside the record (docs/search.md): one FTS5 table
 * with the porter tokenizer the knowledge index uses, and a plain table of
 * what each row is. Deleting the file loses nothing; the indexer rebuilds it.
 */
export class SearchIndex {
  private db: Database.Database;

  constructor(private readonly path: string) {
    this.db = SearchIndex.open(path);
  }

  /** The file is disposable: one SQLite cannot open or set up is deleted and made new, as one of another format is. */
  private static open(path: string): Database.Database {
    mkdirSync(dirname(path), { recursive: true });
    try {
      return SearchIndex.openOnce(path);
    } catch {
      SearchIndex.removeFiles(path);
      return SearchIndex.openOnce(path);
    }
  }

  private static openOnce(path: string): Database.Database {
    let db = new Database(path);
    const format = SearchIndex.formatOf(db);
    if (format !== undefined && format !== SEARCH_INDEX_FORMAT) {
      db.close();
      SearchIndex.removeFiles(path);
      db = new Database(path);
    }
    // A removed record's words must not linger in the file's free pages.
    // i18n-exempt: SQL, never shown to a person
    db.pragma("secure_delete = ON");
    // i18n-exempt: SQL, never shown to a person
    db.pragma("journal_mode = WAL");
    // i18n-exempt: SQL, never shown to a person
    db.pragma("synchronous = NORMAL");
    // i18n-exempt: SQL, never shown to a person
    db.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS docs_meta (
        rowid INTEGER PRIMARY KEY,
        kind TEXT NOT NULL,
        doc_id TEXT NOT NULL,
        key TEXT,
        title TEXT NOT NULL,
        state TEXT NOT NULL,
        closed INTEGER NOT NULL,
        project_id TEXT,
        at INTEGER NOT NULL,
        fingerprint TEXT NOT NULL,
        UNIQUE (kind, doc_id)
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5 (
        ${COLUMNS.join(", ")}, tokenize = 'porter unicode61'
      );
    `);
    // i18n-exempt: SQL, never shown to a person
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('format', ?)").run(
      String(SEARCH_INDEX_FORMAT),
    );
    return db;
  }

  private static formatOf(db: Database.Database): number | undefined {
    try {
      // i18n-exempt: SQL, never shown to a person
      const row = db.prepare("SELECT value FROM meta WHERE key = 'format'").get() as
        | { value: string }
        | undefined;
      return row ? Number(row.value) : undefined;
    } catch {
      // No meta table yet: a new file, or one that is not an index of ours.
      return undefined;
    }
  }

  private static removeFiles(path: string): void {
    for (const suffix of ["", "-wal", "-shm"]) rmSync(`${path}${suffix}`, { force: true });
  }

  /** Every row's fingerprint, by kind and id. */
  fingerprints(): Map<string, string> {
    // i18n-exempt: SQL, never shown to a person
    const rows = this.db.prepare("SELECT kind, doc_id, fingerprint FROM docs_meta").all() as {
      kind: string;
      doc_id: string;
      fingerprint: string;
    }[];
    return new Map(rows.map((row) => [`${row.kind}:${row.doc_id}`, row.fingerprint]));
  }

  /** Whether one full pass over the record has finished. */
  get complete(): boolean {
    // i18n-exempt: SQL, never shown to a person
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'complete'").get() as
      | { value: string }
      | undefined;
    return row?.value === "1";
  }

  setComplete(complete: boolean): void {
    this.db
      // i18n-exempt: SQL, never shown to a person
      .prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('complete', ?)")
      .run(complete ? "1" : "0");
  }

  transaction<T>(work: () => T): T {
    return this.db.transaction(work)();
  }

  put(doc: IndexedDoc): void {
    this.remove(doc.kind, doc.id);
    const meta = this.db
      .prepare(
        // i18n-exempt: SQL, never shown to a person
        `INSERT INTO docs_meta (kind, doc_id, key, title, state, closed, project_id, at, fingerprint)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        doc.kind,
        doc.id,
        doc.key,
        doc.title,
        doc.state,
        doc.closed ? 1 : 0,
        doc.projectId,
        doc.at,
        doc.fingerprint,
      );
    const clip = (text: string) => text.slice(0, COLUMN_LIMIT);
    this.db
      // i18n-exempt: SQL, never shown to a person
      .prepare(`INSERT INTO docs (rowid, ${COLUMNS.join(", ")}) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(
        meta.lastInsertRowid,
        clip(doc.title),
        doc.key ?? "",
        clip(doc.body),
        clip(doc.thread),
        clip(doc.reports),
        clip(doc.ending),
      );
  }

  remove(kind: string, id: string): void {
    const row = this.db
      // i18n-exempt: SQL, never shown to a person
      .prepare("SELECT rowid FROM docs_meta WHERE kind = ? AND doc_id = ?")
      .get(kind, id) as { rowid: number } | undefined;
    if (!row) return;
    // i18n-exempt: SQL, never shown to a person
    this.db.prepare("DELETE FROM docs WHERE rowid = ?").run(row.rowid);
    // i18n-exempt: SQL, never shown to a person
    this.db.prepare("DELETE FROM docs_meta WHERE rowid = ?").run(row.rowid);
  }

  /** Cards and tasks the words match, a title or key hit before a body hit, then newer first. */
  search(query: IndexQuery): { hits: IndexHit[]; total: number } {
    const match = matchFor(query.words);
    const kinds = (query.kinds ?? ["card", "task"]).filter((kind) => kind !== "knowledge");
    if (!match || kinds.length === 0) return { hits: [], total: 0 };
    const states = query.state && query.state !== "any";
    const where = [
      // i18n-exempt: SQL, never shown to a person
      "docs MATCH ?",
      // i18n-exempt: SQL, never shown to a person
      `m.kind IN (${kinds.map(() => "?").join(", ")})`,
      ...(states ? ["m.closed = ?"] : []),
      ...(query.projectId ? ["m.project_id = ?"] : []),
      ...(query.since !== undefined ? ["m.at >= ?"] : []),
      ...(query.until !== undefined ? ["m.at < ?"] : []),
    ].join(" AND ");
    const args = [
      match,
      ...kinds,
      ...(states ? [query.state === "closed" ? 1 : 0] : []),
      ...(query.projectId ? [query.projectId] : []),
      ...(query.since !== undefined ? [query.since] : []),
      ...(query.until !== undefined ? [query.until] : []),
    ];
    // i18n-exempt: SQL, never shown to a person
    const from = "FROM docs JOIN docs_meta m ON m.rowid = docs.rowid";
    const total =
      // i18n-exempt: SQL, never shown to a person
      (
        this.db.prepare(`SELECT COUNT(*) AS hits ${from} WHERE ${where}`).get(...args) as {
          hits: number;
        }
      ).hits;
    const titled = `{title key} : (${match})`;
    const rows = this.db
      .prepare(
        // i18n-exempt: SQL, never shown to a person
        `SELECT m.rowid AS rowid, m.kind, m.doc_id AS id, m.key, m.title, m.state, m.project_id AS projectId, m.at,
           m.rowid IN (SELECT rowid FROM docs WHERE docs MATCH ?) AS titleHit
         ${from} WHERE ${where}
         ORDER BY titleHit DESC, m.at DESC, m.rowid DESC LIMIT ?`,
      )
      .all(titled, ...args, query.window) as (Omit<IndexHit, "where" | "snippet" | "titleHit"> & {
      rowid: number;
      titleHit: number;
    })[];
    return {
      total,
      hits: rows.map(({ rowid, titleHit, ...row }, position) => ({
        ...row,
        titleHit: titleHit === 1,
        ...(position >= (query.textFrom ?? 0)
          ? this.placeOf(rowid, match)
          : { where: "body" as const, snippet: "" }),
      })),
    };
  }

  /** The first column every word matches in, and a snippet of it. */
  private placeOf(rowid: number, match: string): { where: SearchPlace; snippet: string } {
    for (const [index, column] of COLUMNS.entries()) {
      const hit = this.db
        .prepare(
          // i18n-exempt: SQL, never shown to a person
          `SELECT snippet(docs, ${index}, '', '', '...', 24) AS snippet FROM docs
           WHERE docs MATCH ? AND rowid = ?`,
        )
        .get(`{${column}} : (${match})`, rowid) as { snippet: string } | undefined;
      if (hit) return { where: column, snippet: clean(hit.snippet) };
    }
    // The words are spread over several columns: show where the body starts.
    const row = this.db
      // i18n-exempt: SQL, never shown to a person
      .prepare("SELECT substr(body, 1, ?) AS snippet FROM docs WHERE rowid = ?")
      .get(SEARCH_SNIPPET_MAX, rowid) as { snippet: string } | undefined;
    return { where: "body", snippet: clean(row?.snippet ?? "") };
  }

  /** Closes the file and deletes it, with its journal; the next open builds an empty one. */
  purge(): void {
    this.db.close();
    SearchIndex.removeFiles(this.path);
    this.db = SearchIndex.open(this.path);
  }

  close(): void {
    this.db.close();
  }
}

function clean(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > SEARCH_SNIPPET_MAX ? `${flat.slice(0, SEARCH_SNIPPET_MAX - 3)}...` : flat;
}
