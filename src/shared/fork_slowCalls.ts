/**
 * Which function was called and how long it took to return, for the app's log
 * (docs/fork_slow-calls.md). The build puts a timer round every named function
 * that does any work (`scripts/fork_time-calls.ts`); each timer ends here, and
 * only a call that reached the limit goes further. No source file calls this
 * module's timers by hand.
 *
 * It imports nothing: every built module loads it, so it loads first.
 */

/** A call that reaches this is logged unless the setting says otherwise: about one frame of a 60 Hz screen. */
export const SLOW_CALL_DEFAULT_MS = 16;

/** What the setting offers, in milliseconds; 0 logs nothing. */
export const SLOW_CALL_LIMITS = [0, 16, 50, 100, 250, 1000] as const;
export type SlowCallLimit = (typeof SLOW_CALL_LIMITS)[number];

/**
 * A call that waits for something else, such as the network or another
 * program, holds nothing up meanwhile, so its whole time is logged only from
 * here, or from the setting when that is longer.
 */
export const SLOW_WAIT_MS = 1000;

/** How many slow calls a window sends its app at once; one that timed more in a second drops the rest. */
export const SLOW_CALLS_PER_REPORT = 100;

/** Calls kept while nothing takes them yet, such as those of a start before the log opens. */
const HELD_MAX = 200;
/**
 * How many calls are timed within so many milliseconds. Reading the clock
 * twice takes about 45 ns, so this keeps the timers to about a hundredth of
 * the time; past it a call runs untimed, and the function that made so many is
 * still timed, since it began before them.
 */
const TIMED_AT_ONCE = 10_000;
const AT_ONCE_MS = 50;
/** How many calls go by untimed before the clock is read again. */
const UNTIMED_BEFORE_LOOK = 1000;
/** The same while timing is off: a whole number, which counts down fastest. */
const UNTIMED_WHILE_OFF = 1_000_000_000;
/** How many logged calls stay known, for the calls round them to take their time off. */
const INSIDE_MAX = 64;

export type SlowCallKind =
  /** It ran from its call to its return. */
  | "ran"
  /** An async function ran this long between two of its waits. */
  | "stretch"
  /** An async function's whole time, its waits included. */
  | "waited";

export type SlowCall = {
  /** When it ended, in milliseconds since 1970. */
  at: number;
  name: string;
  /** Its source file under `src/`. */
  file: string;
  kind: SlowCallKind;
  ms: number;
  /** `ms` less the calls inside it that were logged themselves. */
  ownMs: number;
};

const clock = () => performance.now();

let limit: number = SLOW_CALL_DEFAULT_MS;
let on = true;
/** Calls until the count below is looked at again, and whether they are timed. */
let left = TIMED_AT_ONCE;
let timed = true;
let countedFrom = 0;
let take: ((call: SlowCall) => void) | null = null;
let held: SlowCall[] = [];
/** The logged spans no later call has round it yet, oldest first. */
const spans: { start: number; ms: number }[] = [];
/** The async call running now, whose own code starts the next one. */
let running: TimedAsyncCall | null = null;

/** From which length a call is logged; 0 stops the timers. */
export function setSlowCallLimit(ms: number): void {
  on = ms > 0;
  limit = on ? ms : Number.POSITIVE_INFINITY;
  timed = on;
  left = 0;
  countedFrom = Number.NEGATIVE_INFINITY;
  if (!on) held = [];
}

/** Takes every slow call from now on, the ones kept since the start first. Answers how to stop. */
export function takeSlowCalls(next: (call: SlowCall) => void): () => void {
  take = next;
  const kept = held;
  held = [];
  for (const call of kept) if (call.ms >= limit) next(call);
  return () => {
    if (take === next) take = null;
  };
}

function log(
  name: string,
  file: string | undefined,
  kind: SlowCallKind,
  ms: number,
  ownMs: number,
): void {
  const call: SlowCall = { at: Date.now(), name, file: file ?? "", kind, ms, ownMs };
  if (take) {
    try {
      take(call);
    } catch {
      // A log that fails never fails the call it timed.
    }
    return;
  }
  held.push(call);
  // A process nobody reads from, such as one that runs one job, stops timing.
  if (held.length >= HELD_MAX) setSlowCallLimit(0);
}

/**
 * Logs a span that held the thread, unless the slow calls inside it account
 * for it: a slow function three calls down would otherwise log its callers too.
 */
function ran(
  start: number,
  end: number,
  name: string,
  file: string | undefined,
  kind: SlowCallKind,
): void {
  const ms = end - start;
  let inside = 0;
  for (let last = spans.at(-1); last && last.start >= start; last = spans.at(-1)) {
    inside += last.ms;
    spans.pop();
  }
  const ownMs = ms - inside;
  const logged = ownMs >= limit;
  // Time no line names yet stays its caller's.
  spans.push({ start, ms: logged ? ms : inside });
  if (spans.length > INSIDE_MAX) spans.shift();
  if (logged) log(name, file, kind, ms, ownMs);
}

/** A function was called: when, or 0 for a call that goes untimed. */
export function callBegan(): number {
  if (left-- > 0) return timed ? clock() : 0;
  if (!on) {
    left = UNTIMED_WHILE_OFF;
    return 0;
  }
  const now = clock();
  timed = now - countedFrom >= AT_ONCE_MS;
  left = timed ? TIMED_AT_ONCE : UNTIMED_BEFORE_LOOK;
  if (!timed) return 0;
  countedFrom = now;
  return now;
}

/** It returned or threw. */
export function callEnded(start: number, name: string, file: string | undefined): void {
  if (start === 0) return;
  const end = clock();
  if (end - start >= limit) ran(start, end, name, file, "ran");
}

/** An async function's timer: `w` before each wait, `r` after it, `c` where an error ended one, `e` at its end. */
export type AsyncCall = {
  w<T>(waitedFor: T): T;
  r<T>(answer: T): T;
  c(): void;
  e(): void;
};

class TimedAsyncCall implements AsyncCall {
  private readonly start = clock();
  /** When it last began to run, or 0 while it waits. */
  private since: number;
  /** The async call whose code called this one. */
  private caller: TimedAsyncCall | null = null;
  private ended = false;
  private waited = false;
  /** How much of its time the logged waits of the calls it made fill, and until when. */
  private filled = 0;
  private filledUntil = 0;

  constructor(
    private readonly name: string,
    private readonly file: string | undefined,
    private readonly stretches: boolean,
  ) {
    this.since = stretches ? this.start : 0;
    this.caller = running;
    if (stretches) running = this;
  }

  w<T>(waitedFor: T): T {
    this.stretchEnded(clock());
    this.since = 0;
    this.handBack();
    this.waited = true;
    return waitedFor;
  }

  r<T>(answer: T): T {
    this.since = clock();
    running = this;
    return answer;
  }

  c(): void {
    if (this.since === 0) this.r(null);
  }

  e(): void {
    const end = clock();
    this.stretchEnded(end);
    if (this.stretches) this.handBack();
    this.ended = true;
    // Past a caller that ended, so a call that starts the next of its kind holds none before it.
    if (this.caller?.ended) this.caller = this.caller.caller;
    const ms = end - this.start;
    if (ms < SLOW_WAIT_MS || ms < limit) return;
    const ownMs = ms - this.filled;
    const logged = ownMs >= SLOW_WAIT_MS && ownMs >= limit;
    this.caller?.fill(this.start, end, logged ? ms : this.filled);
    if (logged) log(this.name, this.file, "waited", ms, ownMs);
  }

  /**
   * A call this one made ended, `named` of its time in the log; calls made side
   * by side count once. One that ended first, as by returning that call's
   * promise, leaves the wait to its own caller.
   */
  private fill(start: number, end: number, named: number): void {
    if (this.ended) {
      this.caller?.fill(start, end, named);
      return;
    }
    this.filled += Math.min(named, end - Math.max(start, this.filledUntil));
    this.filledUntil = end;
  }

  /** Before its first wait its caller runs on; after one, nothing called it. */
  private handBack(): void {
    running = this.waited ? null : this.caller;
  }

  private stretchEnded(end: number): void {
    if (this.since === 0 || end - this.since < limit) return;
    ran(this.since, end, this.name, this.file, "stretch");
  }
}

const UNTIMED: AsyncCall = {
  w: (waitedFor) => waitedFor,
  r: (answer) => answer,
  c: () => {},
  e: () => {},
};

/** An async function was called; `stretches` is false for one whose waits the build cannot mark. */
export function asyncCallBegan(
  name: string,
  file: string | undefined,
  stretches = true,
): AsyncCall {
  return on ? new TimedAsyncCall(name, file, stretches) : UNTIMED;
}
