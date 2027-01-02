import { createHash } from "node:crypto";
import type { ModelSession } from "../session/session";
import { FIRSTMATE_RECIPIENT } from "../storage/inboxStore";
import type { DecisionCapture, ServedInput } from "./decisionCapture";
import type { FirstmateAgentOptions } from "./firstmateAgentOptions";
import type { FirstmateSeat } from "./firstmateSeat";
import type { AcceptedSteer, FirstmateTurn } from "./firstmateTurn";
import type { TakeBacks } from "./takeBack";
import { captainTurn, captainTurnRef } from "./wakes";

/** What the steers borrow from the agent, which runs the turn they go into. */
export type FirstmateSteersHost = {
  options: FirstmateAgentOptions;
  seat: FirstmateSeat;
  /** Fork: its `seq` moves with each of the captain's messages steered in. */
  turn: Pick<FirstmateTurn, "seq">;
  /** Fork: the session refused exactly this text (`ContextDelivery.refused`). */
  refused(text: string): void;
  decisions: DecisionCapture;
  takeBacks: TakeBacks;
  /** The messages credited once the session reads exactly this text. */
  expectRead(text: string, asks: string[]): void;
  /** Whether the closing turn still waits for the session to read this text. */
  awaitsRead(sha: string): boolean;
  disposed(): boolean;
  /** No turn of the first mate's will hold a held message as it was sent: its copy on the lane is due. */
  handedBack(held: HeldSteer): void;
};

/**
 * A captain's steer whose turn closed before the client said whether it took
 * it: the client may still answer it in a turn it starts by itself. Its copy
 * waits on the lane in flight, so no drain delivers it a second time and a
 * quit or crash still does.
 */
export type HeldSteer = {
  /** The first of the messages that went in under this input. */
  readonly steer: AcceptedSteer;
  /** Every message that went in under this input, oldest first: a condense's batch is several. */
  readonly steers: readonly AcceptedSteer[];
  readonly input: ServedInput;
  readonly sha: string;
  /** The lane row of `steer`. */
  readonly row: number;
  /** The lane rows of `steers`, in the same order. */
  readonly rows: readonly number[];
};

/**
 * The first mate's steers (docs/inbox.md): the captain's words sent into a
 * running turn, the copy of them parked on the lane until the session takes
 * them, and the app's own steers beside them. The agent owns the turn and
 * lends what these need (`FirstmateSteersHost`).
 */
export class FirstmateSteers {
  /** The captain's steers the session accepted since the last turn ended, oldest first. */
  accepted: AcceptedSteer[] = [];
  /** What each accepted steer went to the session as, whose text it hands back unread. */
  private readonly steerInputs = new WeakMap<AcceptedSteer, ServedInput>();
  /** The lane rows of steers the session has not answered for yet: each still waits there as its message. */
  private readonly offered = new Map<AcceptedSteer, number>();
  private heldSteers: HeldSteer[] = [];
  /** The app's own steers into a running turn (a fold's recovery, a take back): never a captain's words to redeliver. */
  private readonly recoverySteers = new Set<string>();
  /** Messages steered into the running turn that the session refused: a later turn reads them. */
  readonly unreadAsks = new Set<string>();
  /** Steer texts that carry several messages (`steerRows`): unread together. */
  private readonly batchedSteers = new Set<string>();

  constructor(private readonly host: FirstmateSteersHost) {}

  /**
   * The captain's words parked on the lane as theirs - the words only, with
   * the pictures their message keeps; the drain frames them under a fresh
   * context block. Answers the row's id.
   */
  park({ words, attachments, aboutCardId, askId, tagSuggestion, place }: AcceptedSteer): number {
    const saved = askId ? this.host.options.tasks.capture.getAsk(askId) : undefined;
    return this.host.options.inbox.enqueue(
      FIRSTMATE_RECIPIENT,
      captainTurn(
        words,
        false,
        attachments,
        askId,
        saved?.through,
        tagSuggestion,
        place,
        saved?.spoken,
      ),
      captainTurnRef(aboutCardId),
      "captain",
    );
  }

  /**
   * Record-first steering (the durable-inbox contract): the row is written
   * before the steer, acknowledged when the session accepts it, and left
   * pending - to be drained as an ordinary turn - when the steer fails.
   * Images ride the live steer only; the durable copy says so, so a
   * redelivered turn never silently loses attachments.
   */
  async steerRecorded(
    session: ModelSession,
    input: ServedInput,
    steer: AcceptedSteer,
    images: Array<{ mimeType: string; data: string }> | undefined,
  ): Promise<void> {
    await this.steerRows(session, input, [{ id: this.park(steer), steer }], images);
  }

  /**
   * `steerRecorded` for rows already on the lane, which may be several
   * messages going in as one steer (`./fork_foldHold`). Answers whether the
   * session took it.
   */
  async steerRows(
    session: ModelSession,
    input: ServedInput,
    rows: { id: number; steer: AcceptedSteer }[],
    images: Array<{ mimeType: string; data: string }> | undefined,
  ): Promise<boolean> {
    const asks = rows.flatMap(({ steer }) => (steer.askId ? [steer.askId] : []));
    this.host.expectRead(input.framed.text, asks);
    for (const askId of asks) this.host.takeBacks.handing(askId, true);
    if (rows.length > 1) this.batchedSteers.add(input.framed.text);
    // Before the session answers: a turn closing in between hands the steer
    // back, and one it does not know as accepted would be lost.
    for (const { id, steer } of rows) {
      this.accepted.push(steer);
      this.steerInputs.set(steer, input);
      this.offered.set(steer, id);
    }
    try {
      await session.steer(input.framed.text, images);
      // An interrupt closed its turn first: the row is the message, whatever the old session says now.
      const kept = rows.filter(({ steer }) => this.offered.delete(steer));
      if (kept.length === 0) return false;
      this.host.options.inbox.ack(kept.map((row) => row.id));
      this.host.decisions.noteSteer(input);
      this.host.turn.seq += 1;
      return true;
    } catch {
      this.host.refused(input.framed.text);
      for (const { steer } of rows) {
        if (!this.offered.delete(steer)) continue;
        this.accepted = this.accepted.filter((entry) => entry !== steer);
        // The row stays pending; the next drain delivers it as a turn, and that
        // turn reads the message, so this one does not judge it.
        const { askId } = steer;
        if (!askId) continue;
        this.unreadAsks.add(askId);
        this.host.takeBacks.handing(askId);
      }
      return false;
    }
  }

  /** The steers a closed turn left with the client, oldest first (`HeldSteer`). */
  get held(): readonly HeldSteer[] {
    return this.heldSteers;
  }

  /**
   * A closing turn's steers its client may still take leave the turn for
   * `held`, before anything files or parks what the turn accepted: a later
   * turn hears the client read each, or its copy is due again.
   */
  holdInQuestion(session: ModelSession): void {
    for (const { text, taken } of session.steersInQuestion?.() ?? []) {
      const sha = createHash("sha256").update(text).digest("hex");
      const steers = this.accepted.filter((entry) => this.textOf(entry) === text);
      const [steer] = steers;
      const input = steer && this.steerInputs.get(steer);
      // The app's own steer has no captain's words to deliver again, and one
      // the turn did read before it closed is that turn's.
      if (!steer || !input || !this.host.awaitsRead(sha)) continue;
      this.accepted = this.accepted.filter((entry) => !steers.includes(entry));
      const rows = steers.map((entry) => this.park(entry));
      this.host.options.inbox.markDelivered(rows);
      for (const { askId } of steers) if (askId) this.unreadAsks.add(askId);
      const held: HeldSteer = { steer, steers, input, sha, row: rows[0] as number, rows };
      this.heldSteers.push(held);
      // A read the agent heard already took it out of `held`. One nobody
      // heard, since the session was let go meanwhile, is as good as none.
      void taken.then(() => this.giveBack(held));
    }
  }

  /** The client read a held steer: its copy on the lane is spent. */
  readHeld(sha: string): HeldSteer | undefined {
    const held = this.heldSteers.find((entry) => entry.sha === sha);
    if (!held) return undefined;
    this.heldSteers = this.heldSteers.filter((entry) => entry !== held);
    this.host.options.inbox.ack([...held.rows]);
    return held;
  }

  /** A quit leaves the row in flight, which the next boot makes due. */
  private giveBack(held: HeldSteer): void {
    if (!this.heldSteers.includes(held) || this.host.disposed()) return;
    this.heldSteers = this.heldSteers.filter((entry) => entry !== held);
    this.host.options.inbox.reparkUndelivered([...held.rows]);
    this.host.handedBack(held);
  }

  /**
   * The captain interrupted the turn these steers went into, and its session
   * is let go of. Answers the lane rows of those it had `read`, which wait
   * with the message it was on, and of the `unread`, due again. A steer whose
   * message a purge deleted goes nowhere. Runs inside the turn's closing
   * write, so it forgets nothing: `leftInterrupted` does once that is saved,
   * and a write that failed leaves them for `leaveFreed`.
   */
  parkInterrupted(read: ReadonlySet<string>): { read: number[]; unread: number[] } {
    const rows = { read: [] as number[], unread: [] as number[] };
    for (const steer of this.accepted) {
      const { askId } = steer;
      if (askId && !this.host.options.tasks.capture.getAsk(askId)) continue;
      const row = this.offered.get(steer) ?? this.park(steer);
      (askId && read.has(askId) ? rows.read : rows.unread).push(row);
    }
    return rows;
  }

  /** What `parkInterrupted` wrote is saved: the lane alone holds these steers now. */
  leftInterrupted(read: ReadonlySet<string>): void {
    for (const { askId } of this.accepted)
      if (askId && !read.has(askId)) this.unreadAsks.add(askId);
    this.leaveFreed();
  }

  /** A turn whose close failed is freed: answers its steers that no lane row holds. */
  leaveFreed(): AcceptedSteer[] {
    const left = this.accepted.filter((steer) => !this.offered.delete(steer));
    this.accepted = [];
    this.recoverySteers.clear();
    return left;
  }

  /** The session holding these was let go of by an interrupt: each is due again without its answer. */
  releaseHeld(): void {
    for (const held of [...this.heldSteers]) this.giveBack(held);
  }

  private textOf(steer: AcceptedSteer): string | undefined {
    return this.steerInputs.get(steer)?.framed.text;
  }

  /**
   * A captain's words steered into this turn that the turn never read go
   * back on the durable inbox as a parked captain turn, which the drain at
   * the turn's end serves as a turn of their own. The window is the turn's
   * own tail: the run has made its last check of the queue, or has ended
   * while this turn is still closing, and a steer then would otherwise wait
   * unseen - its row already acknowledged - for whatever turn came next.
   * Runs with `running` already false and nothing awaited since, so no new
   * steer can land between the look and the park. Returns the steers the
   * turn did read.
   */
  redeliverUndeliveredSteers(session: ModelSession): AcceptedSteer[] {
    const { accepted } = this;
    this.accepted = [];
    // A fold's recovery steer is the app's own: an unread one leaves the
    // recovery set for the next input instead.
    const undelivered = session
      .takeUndeliveredSteers()
      .filter((text) => !this.recoverySteers.has(text));
    this.recoverySteers.clear();
    if (undelivered.length === 0) {
      this.batchedSteers.clear();
      return accepted;
    }
    // Each text handed back is the steer it was sent as, oldest first: a
    // session may refuse one steer and take a later one. A text matching
    // none falls back to the newest steer left, as a queue delivering
    // oldest first leaves its newest.
    const left = [...accepted];
    const unread = new Set<AcceptedSteer>();
    for (const text of undelivered) {
      // Messages that went in as one steer are unread together.
      const batched = this.batchedSteers.has(text);
      do {
        const at = left.findIndex((steer) => this.textOf(steer) === text);
        const [steer] = left.splice(at >= 0 ? at : left.length - 1, 1);
        if (steer) unread.add(steer);
      } while (batched && left.some((steer) => this.textOf(steer) === text));
    }
    this.batchedSteers.clear();
    // Each stays accepted until its own row is saved, so a write that fails
    // leaves the rest for `leaveFreed`.
    this.accepted = [...accepted];
    for (const steer of accepted) {
      if (unread.has(steer)) {
        this.park(steer);
        if (steer.askId) this.unreadAsks.add(steer.askId);
      }
      this.accepted = this.accepted.filter((entry) => entry !== steer);
    }
    return accepted.filter((steer) => !unread.has(steer));
  }

  /** The app's own steer. Not queued, a fold's recovery stays set and a take back's gate holds alone. */
  appSteer(input: ServedInput, first = false): void {
    const session = this.host.seat.session;
    if (!session) return;
    this.recoverySteers.add(input.framed.text);
    this.host.expectRead(input.framed.text, []);
    const text = input.framed.text;
    const steer = first && session.steerFirst ? session.steerFirst(text) : session.steer(text);
    steer.then(
      () => this.host.decisions.noteSteer(input),
      () => this.host.refused(text),
    );
  }
}
