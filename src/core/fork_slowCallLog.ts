import { appendFile, mkdir, open, rename, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type SlowCall, setSlowCallLimit, takeSlowCalls } from "@shared/fork_slowCalls";

/**
 * The log of slow calls (docs/fork_slow-calls.md): a line for each function
 * that took long to return, in the app's output and in a file of its own,
 * since an app opened from the Dock has its output thrown away. The log page's
 * Host log reads both.
 */

/** How large a file grows before it moves aside; it and the one before it stay. */
const MAX_BYTES = 2 * 1024 * 1024;
/** How much of each file's end the log page reads, every two seconds while it shows the Host log. */
const READ_BYTES = 256 * 1024;
/** Lines wait this long and go out together, so a busy moment is one write. */
const WRITE_EVERY_MS = 1000;
const MINUTE_MS = 60_000;
/** New functions named within a minute, and functions whose repeats its end names: more are only counted. */
const NAMED_A_MINUTE = 40;
const REPEATED_A_MINUTE = 20;

/** The first mate's own file, and that of a window whose first mate runs in another process or computer. */
export function slowCallFiles(dataDir: string): { home: string; window: string } {
  return {
    home: join(dataDir, "logs", "slow-calls.log"),
    window: join(dataDir, "logs", "window-slow-calls.log"),
  };
}

function aside(path: string): string {
  return path.replace(/\.log$/, ".old.log");
}

type Repeated = { call: SlowCall; more: number; maxMs: number };

export class SlowCallLog {
  private readonly functions = new Map<string, Repeated>();
  private named = 0;
  private lines: string[] = [];
  private writing: Promise<void> = Promise.resolve();
  private writeTimer: ReturnType<typeof setTimeout> | null = null;
  private minuteTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly path: string,
    // i18n-exempt: lines of the app's own log, never shown in its window
    private readonly print: (text: string) => void = (text) => console.info(text),
  ) {}

  /** A function's first slow call in a minute is a line; its others are one line when the minute ends. */
  readonly add = (call: SlowCall): void => {
    this.minuteTimer ??= later(() => this.endMinute(), MINUTE_MS);
    const key = `${call.kind} ${call.file} ${call.name}`;
    const known = this.functions.get(key);
    if (known) {
      known.more++;
      known.maxMs = Math.max(known.maxMs, call.ms);
      return;
    }
    const line = this.named < NAMED_A_MINUTE;
    this.functions.set(key, { call, more: line ? 0 : 1, maxMs: call.ms });
    if (!line) return;
    this.named++;
    this.say(call.at, slowCallWords(call));
  };

  private endMinute(): void {
    if (this.minuteTimer) clearTimeout(this.minuteTimer);
    this.minuteTimer = null;
    const repeated = [...this.functions.values()]
      .filter(({ more }) => more > 0)
      .sort((a, b) => b.maxMs - a.maxMs);
    this.functions.clear();
    this.named = 0;
    const now = Date.now();
    // i18n-exempt: a line of the app's own log, beside its other English ones
    for (const { call, more, maxMs } of repeated.slice(0, REPEATED_A_MINUTE))
      this.say(
        now,
        `${call.name} was slow ${times(more)} more within a minute, up to ${ms(maxMs)} (${call.file})`,
      );
    const rest = repeated.slice(REPEATED_A_MINUTE);
    if (rest.length === 0) return;
    const calls = rest.reduce((sum, { more }) => sum + more, 0);
    // i18n-exempt: a line of the app's own log, beside its other English ones
    this.say(
      now,
      `${calls} more slow calls of ${rest.length} other functions within a minute, up to ${ms(rest[0]?.maxMs ?? 0)}`,
    );
  }

  private say(at: number, words: string): void {
    this.lines.push(`${new Date(at).toISOString()} [slow] ${words}`);
    this.writeTimer ??= later(() => this.flush(), WRITE_EVERY_MS);
  }

  private flush(): void {
    if (this.writeTimer) clearTimeout(this.writeTimer);
    this.writeTimer = null;
    if (this.lines.length === 0) return;
    const text = this.lines.join("\n");
    this.lines = [];
    this.print(text);
    // A line that cannot be written is dropped: the log never holds up the app.
    this.writing = this.writing.then(() => append(this.path, `${text}\n`)).catch(() => {});
  }

  /** Writes what is left, the minute's repeats included, before the app quits. */
  stop(): Promise<void> {
    this.endMinute();
    this.flush();
    return this.writing;
  }
}

function later(run: () => void, delay: number): ReturnType<typeof setTimeout> {
  const timer = setTimeout(run, delay);
  timer.unref?.();
  return timer;
}

async function append(path: string, text: string): Promise<void> {
  const size = await stat(path).then(
    (found) => found.size,
    () => 0,
  );
  if (size > MAX_BYTES) await rename(path, aside(path));
  try {
    await appendFile(path, text, { mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    // Only the logs folder is made: a data folder that is gone stays gone.
    await mkdir(dirname(path), { mode: 0o700 });
    await appendFile(path, text, { mode: 0o600 });
  }
}

/** One slow call in words: what was called, how long it took to return, and where it is written. */
export function slowCallWords(call: SlowCall): string {
  // i18n-exempt: a line of the app's own log, beside its other English ones
  const own =
    call.ms - call.ownMs >= 1 ? `, ${ms(call.ownMs)} of it outside the slow calls inside it` : "";
  if (call.kind === "stretch")
    // i18n-exempt: a line of the app's own log, beside its other English ones
    return `${call.name} ran ${ms(call.ms)} between its waits${own} (${call.file})`;
  // i18n-exempt: a line of the app's own log, beside its other English ones
  const waits = call.kind === "waited" ? ", its waits included" : "";
  // i18n-exempt: a line of the app's own log, beside its other English ones
  return `${call.name} took ${ms(call.ms)} to return${waits}${own} (${call.file})`;
}

function ms(value: number): string {
  return `${Math.round(value)} ms`;
}

function times(count: number): string {
  // i18n-exempt: a line of the app's own log, beside its other English ones
  return count === 1 ? "once" : `${count} times`;
}

/** The log a process with a first mate keeps, which a window of the same process adds to. */
let home: SlowCallLog | null = null;

/** Keeps the log while the first mate runs, at the limit its setting gives. Answers how to end it. */
export function keepSlowCalls(dataDir: string, limit: number): () => Promise<void> {
  const log = new SlowCallLog(slowCallFiles(dataDir).home);
  home = log;
  setSlowCallLimit(limit);
  const stop = takeSlowCalls(log.add);
  return () => {
    stop();
    if (home === log) home = null;
    return log.stop();
  };
}

/**
 * Takes what a window's page timed (`inf:window:slow-calls`). A process with
 * no first mate of its own, such as a window of one on another computer, keeps
 * its own file and goes by the limit the page read from that first mate.
 */
export function windowSlowCalls(
  dataDir: string,
): (report: { limitMs: number; calls: SlowCall[] }) => void {
  let own: SlowCallLog | null = null;
  return ({ limitMs, calls }) => {
    if (!home) {
      if (!own) {
        own = new SlowCallLog(slowCallFiles(dataDir).window);
        takeSlowCalls(own.add);
      }
      setSlowCallLimit(limitMs);
    }
    for (const call of calls) (home ?? own)?.add(call);
  };
}

/** The newest slow-call lines of each file this computer keeps, oldest first, with when each was written. */
export async function readSlowCallLines(dataDir: string): Promise<{ at: number; line: string }[]> {
  const texts = await Promise.all(Object.values(slowCallFiles(dataDir)).map(endOf));
  return texts
    .flatMap((text) => text.split("\n"))
    .map((line) => ({ at: Date.parse(line.slice(0, line.indexOf(" "))), line }))
    .filter(({ at }) => !Number.isNaN(at))
    .sort((a, b) => a.at - b.at);
}

/** A file's last whole lines, at most `READ_BYTES` of them, or none when it cannot be read. */
async function endOf(path: string): Promise<string> {
  try {
    const file = await open(path, "r");
    try {
      const { size } = await file.stat();
      const from = Math.max(0, size - READ_BYTES);
      const { buffer, bytesRead } = await file.read(
        Buffer.alloc(size - from),
        0,
        size - from,
        from,
      );
      const text = buffer.toString("utf8", 0, bytesRead);
      return from > 0 ? text.slice(text.indexOf("\n") + 1) : text;
    } finally {
      await file.close();
    }
  } catch {
    return "";
  }
}

/**
 * The run's own lines with the slow calls its file lacks put where their time
 * falls. Only the slow-call lines of a run's output carry a time, so the rest
 * keep their places round those, and what came after all of them goes last.
 */
export function withSlowCalls(
  lines: readonly string[],
  slow: readonly { at: number; line: string }[],
): string[] {
  const printed = new Set(lines);
  const missing = slow.filter(({ line }) => !printed.has(line));
  const all: string[] = [];
  let next = 0;
  for (const line of lines) {
    if (line.includes(" [slow] ")) {
      const at = Date.parse(line.slice(0, line.indexOf(" ")));
      for (let one = missing[next]; one && one.at < at; one = missing[++next]) all.push(one.line);
    }
    all.push(line);
  }
  return [...all, ...missing.slice(next).map(({ line }) => line)];
}
