import type { FmEvent } from "@shared/events";
import { inLanguage } from "@shared/i18n/current";
import { SOURCE_LANGUAGE } from "@shared/i18n/languages";
import * as m from "@shared/i18n/messages.generated";
import type { LastTurnReply } from "@shared/lastTurn";
import type { ModelSession } from "../session/session";
import { FIRSTMATE_RECIPIENT, type InboxRow, type InboxStore } from "../storage/inboxStore";
import type { SettingsStore } from "../storage/settingsStore";
import type { TaskService } from "../tasks/taskService";

export type FoldHoldHost = {
  tasks: TaskService;
  inbox: InboxStore;
  settings: SettingsStore;
  broadcastEvent(event: FmEvent): void;
  now(): number;
  session(): ModelSession | undefined;
  running(): boolean;
  /** The next context block carries the fold's recovery, complete. */
  noteFold(): void;
  /**
   * Steers the waiting messages into the running turn, as one input. Answers
   * false when the turn may take none, and they stay on the lane.
   */
  carry(session: ModelSession, rows: InboxRow[]): boolean;
  drain(): void;
};

/**
 * While the first mate's conversation condenses, what would be steered into
 * it waits on the inbox instead, and goes in together once the condense ends
 * (docs/inbox.md, "Held during a condense").
 *
 * Which messages wait is read back from the record (their reply line's
 * `waiting` mark), so a restart in the middle of a condense keeps them: their
 * rows are ordinary pending captain turns that the next drain serves.
 */
export class FoldHold {
  /** The session that is condensing: a detached or replaced one holds nothing. */
  private folding: ModelSession | undefined;
  private recovered = false;

  constructor(private readonly host: FoldHoldHost) {}

  get holding(): boolean {
    return (
      this.folding !== undefined &&
      this.folding === this.host.session() &&
      this.host.settings.getHoldDuringCondense()
    );
  }

  start(): void {
    this.folding = this.host.session();
    this.recovered = false;
  }

  /**
   * The turn failed or broke while condensing. Answers the messages that
   * waited on it, which the caller queues behind the words they followed.
   */
  drop(): InboxRow[] {
    if (this.folding === undefined) return [];
    this.folding = undefined;
    return this.waitingRows();
  }

  end(failed: boolean): void {
    if (this.folding === undefined) return;
    this.folding = undefined;
    const rows = this.waitingRows();
    if (rows.length === 0) return;
    // The one context block the messages go in with is the recovery too.
    if (!failed) this.host.noteFold();
    const session = this.host.session();
    if (this.host.running() && session) {
      const steered = this.host.carry(session, rows);
      this.recovered = !failed && steered;
      if (!steered) this.stillWaiting(rows);
      return;
    }
    this.recovered = !failed;
    // After the backend's own report of the fold, which arrives in this tick.
    setImmediate(() => this.host.drain());
  }

  /** Whether the waiting messages already carried this fold's recovery. Answers once. */
  takeRecovered(): boolean {
    const recovered = this.recovered;
    this.recovered = false;
    return recovered;
  }

  /** The message is waiting: its line says so, and it can be taken back. */
  mark(askId: string): void {
    this.line(askId, {
      text: saved(m.shellLastTurnWaitingFold),
      eligibility: "queued",
      waiting: askId,
    });
  }

  waiting(askId: string): boolean {
    const { capture } = this.host.tasks;
    return (
      capture.askReply(askId)?.waiting === askId && capture.getAsk(askId)?.takenBackAt === undefined
    );
  }

  /** The condense is over and these still wait, so their lines stop naming it. */
  stillWaiting(rows: readonly InboxRow[]): void {
    for (const askId of captainAsks(rows)) {
      if (!this.waiting(askId)) continue;
      this.line(askId, {
        text: saved(m.shellLastTurnWaiting),
        eligibility: "queued",
        waiting: askId,
      });
    }
  }

  /** A turn was handed these rows: a message among them that waited says so no longer. */
  sent(rows: readonly InboxRow[]): void {
    for (const askId of captainAsks(rows)) {
      if (!this.waiting(askId)) continue;
      this.host.tasks.capture.setAskReply(askId, null);
      // A window too old to know `cleared` draws the text.
      this.host.broadcastEvent({
        type: "firstmate_reply",
        text: saved(m.shellLastTurnWorking),
        cleared: true,
        askId,
      });
    }
  }

  private waitingRows(): InboxRow[] {
    return this.host.inbox
      .pending(FIRSTMATE_RECIPIENT, this.host.now(), { limit: 50 })
      .filter(
        (row) =>
          row.facts?.kind === "captain-turn" &&
          row.facts.askId !== undefined &&
          this.waiting(row.facts.askId),
      );
  }

  private line(askId: string, reply: LastTurnReply): void {
    this.host.tasks.capture.setAskReply(askId, reply);
    this.host.broadcastEvent({ type: "firstmate_reply", ...reply, askId });
  }
}

const captainAsks = (rows: readonly InboxRow[]) =>
  rows.flatMap((row) =>
    row.facts?.kind === "captain-turn" && row.facts.askId ? [row.facts.askId] : [],
  );

/** Saved English, as every line kept beside a message is (docs/i18n.md, "Saved facts"). */
const saved = (words: () => string) => inLanguage(SOURCE_LANGUAGE, words);
