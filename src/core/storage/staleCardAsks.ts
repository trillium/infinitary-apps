import type { AppDatabase } from "./db";

/** What the stale check last asked about one card: when, and the facts it was shown. */
export type StaleAsked = { at: number; fingerprint: string };

/**
 * The stale card check's memory of what it asked (docs/stale-cards.md), kept
 * so a restart inside the hour asks nothing again. No migration makes the
 * table: it is made when the home starts, like the daily usage totals' at their first read, and a record
 * reversed to an older migration simply forgets, which asks once more.
 */
export class StaleCardAsks {
  constructor(private readonly db: AppDatabase) {
    // i18n-exempt: SQL, never shown
    db.exec(`CREATE TABLE IF NOT EXISTS stale_card_asks (
      card_id TEXT PRIMARY KEY,
      asked_at INTEGER NOT NULL,
      fingerprint TEXT NOT NULL
    )`);
  }

  get(cardId: string): StaleAsked | undefined {
    const row = this.db
      // i18n-exempt: SQL, never shown
      .prepare("SELECT asked_at, fingerprint FROM stale_card_asks WHERE card_id = ?")
      .get(cardId) as { asked_at: number; fingerprint: string } | undefined;
    return row ? { at: row.asked_at, fingerprint: row.fingerprint } : undefined;
  }

  set(cardId: string, asked: StaleAsked): void {
    this.db
      .prepare(
        // i18n-exempt: SQL, never shown
        `INSERT INTO stale_card_asks (card_id, asked_at, fingerprint) VALUES (?, ?, ?)
         ON CONFLICT(card_id) DO UPDATE SET asked_at = excluded.asked_at, fingerprint = excluded.fingerprint`,
      )
      .run(cardId, asked.at, asked.fingerprint);
  }

  ids(): string[] {
    return (
      // i18n-exempt: SQL, never shown
      (this.db.prepare("SELECT card_id FROM stale_card_asks").all() as { card_id: string }[]).map(
        (row) => row.card_id,
      )
    );
  }

  delete(cardId: string): void {
    // i18n-exempt: SQL, never shown
    this.db.prepare("DELETE FROM stale_card_asks WHERE card_id = ?").run(cardId);
  }
}
