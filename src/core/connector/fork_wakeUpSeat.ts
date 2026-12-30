import { DECIDED_NOTE_KEY } from "@shared/fork_decided";
import { type Said, said } from "@shared/i18n/said";
import { connectorThrough } from "@shared/through";
import type {
  SeatCall,
  SeatChoice,
  SeatEnd,
  SeatFacts,
  SeatOutcome,
} from "../orchestrator/fork_seatWakes";
import { renderWake } from "../orchestrator/wakes";
import { FIRSTMATE_RECIPIENT, type InboxRow, type InboxStore } from "../storage/inboxStore";
import { ToolRefused } from "./toolRefusals";

/**
 * The wake-up seat (docs/connector.md, "The wake-up seat"): while the captain
 * has switched it on for one connected program, each wake-up on the first
 * mate's lane that is not the captain's own waits for that program, which
 * reads it and answers it, changes it or passes it on. A time limit sends it
 * on as the app wrote it.
 *
 * The seat is kept in memory only, so it is off at every start and no file
 * edit turns it on. A held wake-up is an ordinary inbox row parked a little
 * past its deadline, so a quit, a crash or a lost timer serves it to the
 * first mate with no help from this class.
 */

/** How long a wake-up waits for the program before it goes on as the app wrote it. */
export const SEAT_LIMIT_MS = 60_000;

/**
 * How far past its deadline a held row's own due time lies. The seat's timer
 * lets a wake-up go at the deadline; were the row due at that same moment, a
 * first mate drain that ran before the timer would take the row as the app
 * wrote it and the record of the calls the program made while holding it
 * would never be written. The row's own due time is only what frees it when
 * no sweep runs.
 */
export const SEAT_SWEEP_GRACE_MS = 5_000;

/** Where the captain turns the seat on, as every refusal names it. */
// i18n-exempt: answered to the connected program, in English
export const SEAT_WHERE =
  "Settings, Integrations, Connected services, on the program's own row: Send first mate wake-ups here first";

/**
 * Kinds the seat never holds, whatever their origin.
 *
 * The first group is what the captain waits on: their own clicks and what
 * came of them, which the first mate's lane also serves without its
 * batching wait (`FirstmateLane.drainInWords`). A kind missing here costs
 * that wake-up at most the time limit, and only while the seat is on.
 *
 * The second is rows the host follows by their kind or id after they are
 * queued (a saved Start, an answer a message waits on, a card's choice, a
 * correction case, a late command's answer that a repeat of the command
 * reads), which a record in their place would strand.
 *
 * The third is the first mate's own continuity, which is no news from
 * outside: its turn resumed, moved or cut by a stop nobody asked for.
 */
const NEVER_HELD: ReadonlySet<string> = new Set([
  "answer-missing",
  "project-setup",
  "device-add",
  "terminal-step",
  "panel-update-asked",
  "move-space-asked",
  "captain-start",
  "firstmate-task-handed",

  "ready-start",
  "requested-response",
  "response-missing",
  "card-choice",
  "correction-review",
  "command-answered",

  "turn-resumed",
  "seat-moved",
  "welcome",
  "unasked-stop",
  "connector-handled",
]);

/** Whether the seat holds this row of the first mate's lane for a program. */
export function seatHolds(row: Pick<InboxRow, "recipient" | "origin" | "facts">): boolean {
  if (row.recipient !== FIRSTMATE_RECIPIENT) return false;
  if (row.origin === "captain") return false;
  // Prose on this lane is the first mate's own context recovery.
  if (!row.facts) return false;
  return !NEVER_HELD.has(row.facts.kind);
}

/** Tools whose call changes nothing, so the record of a held wake-up leaves them out. */
const READS: ReadonlySet<string> = new Set([
  "chat_updates",
  "screens",
  "screenshot",
  "window_commands",
  "programs",
  "wake_ups",
  "wake_up",
]);

const CALL_WORDS = 300;
const CALLS_KEPT = 40;
const GONE_KEPT = 200;

export type SeatAct = {
  id: string;
  do: "pass" | "answer" | "change";
  words?: string | undefined;
  why?: string | undefined;
  open?: string | undefined;
  choices?: SeatChoice[] | undefined;
};

type Held = {
  rowId: number;
  arrivedAt: number;
  deadline: number;
  readAt?: number;
  calls: SeatCall[];
};

export type SeatTask = { id: string; key: string };

export type WakeUpSeatOptions = {
  inbox: InboxStore;
  now: () => number;
  limitMs?: number;
  /** Whether the program may hold the seat now (`mayHoldSeat`). */
  usable: (program: string) => boolean;
  /** One line of the app's Activity. */
  activity: (line: Said) => void;
  tasks: {
    get: (id: string) => SeatTask | undefined;
    byKey: (key: string) => SeatTask | undefined;
    note: (
      id: string,
      text: string,
      options: { news: boolean; feed: boolean; data: Record<string, unknown> },
    ) => void;
  };
  /** Words a fact is saved beside, for a reader that words nothing itself. */
  english: (line: Said) => string;
  /** Called when the seat goes on or off, so every window draws it. */
  changed?: () => void;
  timer?: {
    set: (ms: number, run: () => void) => unknown;
    clear: (handle: unknown) => void;
  };
};

const wakeUpId = (rowId: number) => `w${rowId}`;

/** The captain's line for each way a wake-up left the seat: in Activity, with its task named, and on that task's record. */
const TOLD = {
  answered: {
    plain: "feedSeatAnswered",
    about: "feedSeatAnsweredAbout",
    task: "feedSeatAnsweredTask",
  },
  changed: { plain: "feedSeatChanged", about: "feedSeatChangedAbout", task: "feedSeatChangedTask" },
  passed: { plain: "feedSeatPassed", about: "feedSeatPassedAbout", task: "feedSeatPassedTask" },
  limit: { plain: "feedSeatLimit", about: "feedSeatLimitAbout", task: "feedSeatLimitTask" },
  ended: { plain: "feedSeatEnded", about: "feedSeatEndedAbout", task: "feedSeatEndedTask" },
} as const;

function cut(text: string | undefined, max: number): string | undefined {
  const line = text?.replace(/\s+/g, " ").trim();
  if (!line) return undefined;
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export class WakeUpSeat {
  private program: string | undefined;
  private readonly held = new Map<number, Held>();
  /** What became of a wake-up that left the seat, so a late act is refused in words. */
  private readonly gone = new Map<number, string>();
  private readonly waiters = new Set<() => void>();
  private timer: unknown;
  private poker: () => void = () => {};
  /** Set while the seat itself queues a record, which is never held. */
  private writing = false;
  private readonly limitMs: number;
  private readonly stop: () => void;

  constructor(private readonly options: WakeUpSeatOptions) {
    this.limitMs = options.limitMs ?? SEAT_LIMIT_MS;
    this.stop = options.inbox.onEnqueue((row) => this.arrived(row));
  }

  /** The first mate's drain, bound once it exists: poked whenever a wake-up is let go. */
  pokeThrough(poke: () => void): void {
    this.poker = poke;
  }

  /** The program the seat is on for, when it is on. */
  on(): string | undefined {
    return this.program;
  }

  /**
   * The captain's switch. On for one program at a time: another program's
   * held wake-ups go on first. False when the program cannot hold it.
   */
  turnOn(program: string): boolean {
    if (!this.options.usable(program)) return false;
    if (this.program === program) return true;
    if (this.program) this.end("another-program");
    this.program = program;
    this.options.activity(said("feedSeatOn", { service: program }));
    this.options.changed?.();
    return true;
  }

  turnOff(program: string): void {
    if (this.program !== program) return;
    this.end("switched-off");
  }

  /** The program can no longer hold the seat (`mayHoldSeat`) or was removed: its seat ends with it. */
  left(program: string): void {
    if (this.program !== program) return;
    this.end("program-left");
  }

  dispose(): void {
    this.stop();
    this.disarm();
    for (const wake of this.waiters) wake();
  }

  /**
   * A new row on any lane, seen before its delivery (`InboxStore.onEnqueue`):
   * only its own due time is written here, in the caller's transaction.
   */
  private arrived(row: InboxRow): void {
    const program = this.program;
    if (!program || this.writing || !seatHolds(row)) return;
    if (!this.options.usable(program)) {
      // No effect inside the caller's transaction: the seat ends right after it.
      queueMicrotask(() => this.left(program));
      return;
    }
    const now = this.options.now();
    const deadline = now + this.limitMs;
    if (!this.options.inbox.fork_dueAt(row.id, deadline + SEAT_SWEEP_GRACE_MS)) return;
    this.held.set(row.id, { rowId: row.id, arrivedAt: now, deadline, calls: [] });
    queueMicrotask(() => {
      this.arm();
      for (const wake of [...this.waiters]) wake();
    });
  }

  /** A held row as it stands, or undefined once a turn was handed it or it is gone. */
  private rowOf(held: Held): InboxRow | undefined {
    const row = this.options.inbox.get(held.rowId);
    return row && row.deliveredAt === null && row.recipient === FIRSTMATE_RECIPIENT
      ? row
      : undefined;
  }

  private forget(rowId: number, became: string): void {
    this.held.delete(rowId);
    this.gone.set(rowId, became);
    while (this.gone.size > GONE_KEPT) {
      const oldest = this.gone.keys().next().value;
      if (oldest === undefined) break;
      this.gone.delete(oldest);
    }
  }

  private mine(program: string): void {
    // i18n-exempt: answered to the connected program, in English
    if (this.program !== program)
      throw new ToolRefused(
        `The wake-up seat is off for ${program}, so no wake-up waits for it and none can be answered. Only the captain turns it on, for one session, in ${SEAT_WHERE}. No program, admin program or words sent through a program can.`,
      );
  }

  /** What the program reads: whether its seat is on, and each wake-up that waits for it. */
  list(program: string): Record<string, unknown> {
    // i18n-exempt: answered to the connected program, in English
    if (this.program !== program)
      return {
        seat: "off",
        note: `No wake-up waits for ${program}: its wake-up seat is off, and the first mate reads every wake-up directly. Only the captain turns it on, for one session, in ${SEAT_WHERE}.`,
        wake_ups: [],
      };
    this.sweep();
    const now = this.options.now();
    const rows: Record<string, unknown>[] = [];
    for (const held of this.held.values()) {
      const row = this.rowOf(held);
      if (!row) {
        // i18n-exempt: answered to the connected program, in English
        this.forget(held.rowId, "went on to the first mate");
        continue;
      }
      held.readAt ??= now;
      rows.push({
        id: wakeUpId(held.rowId),
        kind: row.facts?.kind ?? "words",
        from: row.origin ?? "agent",
        ...this.aboutOf(row),
        arrived: new Date(held.arrivedAt).toISOString(),
        seconds_left: Math.max(0, Math.ceil((held.deadline - now) / 1000)),
        words: renderWake(row),
      });
    }
    // i18n-exempt: answered to the connected program, in English
    return {
      seat: "on",
      limit_seconds: Math.round(this.limitMs / 1000),
      note: "Each wake-up listed here waits for you until its seconds_left run out, then goes to the first mate as the app wrote it. Answer each with wake_up. The captain's own messages and clicks never wait here.",
      wake_ups: rows,
    };
  }

  /** Resolves when a wake-up waits for the program, or after `ms`. */
  async waitFor(program: string, ms: number, wait: (ms: number) => Promise<void>): Promise<void> {
    if (this.program !== program || ms <= 0) return;
    if ([...this.held.values()].some((held) => this.rowOf(held))) return;
    let wake: () => void = () => {};
    const woken = new Promise<void>((resolve) => {
      wake = resolve;
    });
    this.waiters.add(wake);
    try {
      await Promise.race([woken, wait(ms)]);
    } finally {
      this.waiters.delete(wake);
    }
  }

  /** A call the program made through another of its tools while it holds wake-ups it has read. */
  noteCall(program: string, tool: string, input: unknown): void {
    if (this.program !== program || READS.has(tool)) return;
    const given = (input ?? {}) as Record<string, unknown>;
    const pick = (...names: string[]) =>
      names.map((name) => given[name]).find((value) => typeof value === "string") as
        | string
        | undefined;
    const about = cut(pick("key", "card", "program", "screen", "channel", "title"), 128);
    const words = cut(pick("words", "text", "goal", "button", "action", "command"), CALL_WORDS);
    const call: SeatCall = { tool, ...(about ? { about } : {}), ...(words ? { words } : {}) };
    for (const held of this.held.values())
      if (held.readAt !== undefined && held.calls.length < CALLS_KEPT) held.calls.push(call);
  }

  /** The program answers, changes or passes on one wake-up. */
  act(program: string, input: SeatAct): Record<string, unknown> {
    this.mine(program);
    const rowId = /^w\d+$/.test(input.id) ? Number(input.id.slice(1)) : Number.NaN;
    const held = this.held.get(rowId);
    const row = held && this.rowOf(held);
    if (!held || !row) {
      // i18n-exempt: answered to the connected program, in English
      if (held) this.forget(rowId, "went on to the first mate");
      const became = this.gone.get(rowId);
      // i18n-exempt: answered to the connected program, in English
      throw new ToolRefused(
        became
          ? `Wake-up ${input.id} no longer waits for ${program}: it ${became}. Nothing was changed, and the first mate is served it once. Read wake_ups for the ones that wait now.`
          : `No wake-up ${input.id} waits for ${program}. Read wake_ups for the ones that wait now.`,
      );
    }
    const words = input.words?.trim() || undefined;
    // i18n-exempt: answered to the connected program, in English
    if (input.do !== "pass" && !words)
      throw new ToolRefused(
        input.do === "answer"
          ? "answer needs words: what you did about this wake-up, which the first mate reads as your account. Nothing was changed."
          : "change needs words: your version, which the first mate reads in place of the wake-up with the original kept under it. Nothing was changed.",
      );
    const why = input.why?.trim() || undefined;
    const open = input.open?.trim() || undefined;
    const choices = (input.choices ?? []).map((choice) => ({
      what: choice.what.trim(),
      state: choice.state,
      ...(choice.task ? { task: choice.task } : {}),
    }));
    const untouched =
      input.do === "pass" && !words && !why && !open && !choices.length && !held.calls.length;
    if (untouched) {
      // i18n-exempt: answered to the connected program, in English
      if (!this.options.inbox.fork_dueAt(rowId, null))
        throw new ToolRefused(
          `Wake-up ${input.id} went on to the first mate before your answer. Nothing was changed.`,
        );
      // i18n-exempt: answered to the connected program, in English
      this.forget(rowId, "was passed on by you, as the app wrote it");
      this.told(program, "passed", row);
      this.rearm();
      this.poker();
      return { id: input.id, passed: "yes", first_mate_reads: "the wake-up as the app wrote it" };
    }
    const outcome: SeatOutcome =
      input.do === "answer" ? "answered" : input.do === "change" ? "changed" : "passed";
    const unknown = this.record(program, row, held, {
      outcome,
      ...(words ? { words } : {}),
      ...(why ? { why } : {}),
      ...(open ? { open } : {}),
      ...(choices.length ? { choices } : {}),
    });
    // i18n-exempt: answered to the connected program, in English
    if (unknown === undefined)
      throw new ToolRefused(
        `Wake-up ${input.id} went on to the first mate before your answer. Nothing was changed.`,
      );
    // i18n-exempt: answered to the connected program, in English
    this.forget(
      rowId,
      outcome === "passed" ? "was passed on by you, with your note" : `was ${outcome} by you`,
    );
    this.rearm();
    this.poker();
    // i18n-exempt: answered to the connected program, in English
    return {
      id: input.id,
      [outcome]: "yes",
      first_mate_reads:
        "one record under your name: the wake-up as the app wrote it, your words, your reason, each choice as done or open, the calls the app saw you make while you held it, and what you left open",
      ...(unknown.length
        ? {
            note: `No task has the key ${unknown.join(", ")}, so those choices are on the first mate's record and on no task.`,
          }
        : {}),
    };
  }

  /**
   * The wake-up leaves the lane and one record under the program's name
   * takes its place, in one write, so the first mate is served exactly one
   * of them. Answers the task keys a choice named that no task has, or
   * undefined when a turn took the wake-up first.
   */
  private record(
    program: string,
    row: InboxRow,
    held: Held,
    given: Pick<SeatFacts, "outcome" | "ended" | "words" | "why" | "open" | "choices">,
  ): string[] | undefined {
    const about = row.ref ? this.options.tasks.get(row.ref) : undefined;
    const facts: SeatFacts = {
      kind: "connector-handled",
      program,
      ...given,
      arrived: {
        kind: row.facts?.kind ?? "words",
        ...(about ? { about: about.key, task: about.id } : {}),
        text: renderWake(row),
      },
      ...(held.calls.length ? { calls: [...held.calls] } : {}),
    };
    const { inbox } = this.options;
    const replaced = inbox.transaction(() => {
      if (inbox.withdraw([row.id]).length !== 1) return false;
      this.writing = true;
      try {
        inbox.enqueue(FIRSTMATE_RECIPIENT, { facts }, row.ref ?? undefined, "agent");
      } finally {
        this.writing = false;
      }
      return true;
    });
    if (!replaced) return undefined;
    this.told(program, given.outcome, row, given.ended);
    const unknown: string[] = [];
    for (const choice of given.choices ?? []) {
      const task = choice.task ? this.options.tasks.byKey(choice.task) : about;
      if (choice.task && !task) unknown.push(choice.task);
      if (!task) continue;
      const line = said(choice.state === "done" ? "feedSeatChoiceDone" : "feedSeatChoiceOpen", {
        choice: choice.what,
      });
      // i18n-exempt: a decided entry is kept on the record for the crew, in English
      this.options.tasks.note(task.id, this.options.english(line), {
        news: true,
        feed: false,
        data: {
          said: line,
          through: connectorThrough(program),
          [DECIDED_NOTE_KEY]: {
            question: cut(`A wake-up for the first mate (${facts.arrived.kind})`, 300) ?? "",
            choice: cut(choice.what, 300) ?? "",
            why: cut(given.why, 300) ?? "",
            change:
              choice.state === "done"
                ? "Tell the first mate what to do instead."
                : "Nothing to change: it is still open.",
          },
        },
      });
    }
    return unknown;
  }

  private aboutOf(row: InboxRow): { about?: string } {
    const task = row.ref ? this.options.tasks.get(row.ref) : undefined;
    return task ? { about: task.key } : {};
  }

  /** One line for the captain: on the task's record, marked From the program, and in Activity. */
  private told(program: string, outcome: SeatOutcome, row: InboxRow, ended?: SeatEnd): void {
    const task = row.ref ? this.options.tasks.get(row.ref) : undefined;
    const lines =
      TOLD[outcome === "unanswered" ? (ended === "time-limit" ? "limit" : "ended") : outcome];
    if (task) {
      const line = said(lines.task);
      this.options.tasks.note(task.id, this.options.english(line), {
        news: true,
        feed: false,
        data: { said: line, through: connectorThrough(program) },
      });
    }
    this.options.activity(
      task
        ? said(lines.about, { service: program, task: task.key })
        : said(lines.plain, { service: program }),
    );
  }

  /** Every wake-up whose time limit passed goes on. */
  private sweep(): void {
    const program = this.program;
    if (!program) return;
    const now = this.options.now();
    let let_go = false;
    for (const held of [...this.held.values()]) {
      if (held.deadline > now) continue;
      this.letGo(program, held, "time-limit");
      let_go = true;
    }
    if (let_go) this.poker();
  }

  /**
   * A held wake-up goes to the first mate without the program's answer: as
   * the app wrote it when the program only read it or never did, and under a
   * record of the calls the app saw when the program had begun to act on it.
   */
  private letGo(program: string, held: Held, ended: SeatEnd): void {
    const row = this.rowOf(held);
    // i18n-exempt: answered to the connected program, in English
    const why =
      ended === "time-limit"
        ? "went on to the first mate when its time limit passed"
        : "went on to the first mate when the seat ended";
    if (!row) {
      this.forget(held.rowId, why);
      return;
    }
    if (held.calls.length > 0) {
      this.record(program, row, held, { outcome: "unanswered", ended });
    } else {
      this.options.inbox.fork_dueAt(row.id, null);
      this.told(program, "unanswered", row, ended);
    }
    this.forget(held.rowId, why);
  }

  private end(ended: SeatEnd): void {
    const program = this.program;
    if (!program) return;
    for (const held of [...this.held.values()]) this.letGo(program, held, ended);
    this.program = undefined;
    this.disarm();
    for (const wake of [...this.waiters]) wake();
    this.options.activity(said("feedSeatOff", { service: program }));
    this.options.changed?.();
    this.poker();
  }

  private disarm(): void {
    if (this.timer === undefined) return;
    (this.options.timer?.clear ?? ((handle) => clearTimeout(handle as NodeJS.Timeout)))(this.timer);
    this.timer = undefined;
  }

  private rearm(): void {
    this.disarm();
    this.arm();
  }

  /**
   * One timer, for the earliest deadline. Its sweep is what lets a wake-up
   * go on time, with its record written first; the row's own due time
   * (`SEAT_SWEEP_GRACE_MS` later) frees it when the timer never fires, so
   * nothing is stranded.
   */
  private arm(): void {
    if (this.timer !== undefined || this.held.size === 0) return;
    const next = Math.min(...[...this.held.values()].map((held) => held.deadline));
    const ms = Math.max(0, next - this.options.now());
    const run = () => {
      this.timer = undefined;
      this.sweep();
      this.arm();
    };
    if (this.options.timer) {
      this.timer = this.options.timer.set(ms, run);
      return;
    }
    const handle = setTimeout(run, ms);
    handle.unref?.();
    this.timer = handle;
  }
}
