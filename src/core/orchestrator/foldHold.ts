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
  /** Steers the waiting messages into the running turn, as one input. */
  carry(session: ModelSession, rows: InboxRow[]): void;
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

  /** The turn failed or broke: what waits goes with its retry. */
  drop(): void {
    this.folding = undefined;
  }

  end(failed: boolean): void {
    if (this.folding === undefined) return;
    this.folding = undefined;
    const rows = this.waitingRows();
    if (rows.length === 0) return;
    if (!failed) {
      // The one context block the messages go in with is the recovery too.
      this.host.noteFold();
      this.recovered = true;
    }
    const session = this.host.session();
    if (this.host.running() && session) this.host.carry(session, rows);
    // After the backend's own report of the fold, which arrives in this tick.
    else setImmediate(() => this.host.drain());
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

  /** A turn was handed these messages: the ones that waited say so no longer. */
  sent(askIds: readonly string[]): void {
    for (const askId of askIds) {
      if (!this.waiting(askId)) continue;
      this.line(askId, { text: saved(m.shellLastTurnSentAfterFold), eligibility: "completed" });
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

/** Saved English, as every line kept beside a message is (docs/i18n.md, "Saved facts"). */
const saved = (words: () => string) => inLanguage(SOURCE_LANGUAGE, words);
