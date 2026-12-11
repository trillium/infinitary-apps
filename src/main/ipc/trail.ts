import { type TrailSelf, trailEnvOf } from "@core/interactionTrail/env";
import { asInteraction } from "@core/interactionTrail/scope";
import { readTrail, TrailLog, withoutHomeFolder } from "@core/interactionTrail/trailLog";
import {
  clip,
  TRAIL_EXPORT_MAX_RECORDS,
  TRAIL_EXPORT_MINUTES,
  TRAIL_FORMAT,
  TRAIL_FORMAT_VERSION,
  type TrailControlled,
  type TrailEnv,
  type TrailExported,
  type TrailId,
  type TrailNote,
  type TrailProbe,
  type TrailRecord,
  type TrailTarget,
  trailHookSchema,
} from "@shared/interactionTrail";
import type { CoreInvokeChannel } from "@shared/ipc";

/** How long a read of the controlled home's version stands, and how soon a failed one is tried again. */
const CONTROLLED_FRESH_MS = 30_000;
const CONTROLLED_RETRY_MS = 5_000;

/** A note whose request never followed it within this long is dropped. */
const AHEAD_STALE_MS = 5_000;

/** How many targets the app remembers having asked the home about. */
const PROBED_MOST = 256;

export type AppTrailOptions = {
  path: string;
  self: TrailSelf;
  /** Asks whichever first mate the window controls now, as the window's own requests go. */
  dispatch: (channel: CoreInvokeChannel, args: unknown[]) => Promise<unknown>;
  /** Writes the export into Downloads: the name it was saved as and its path. */
  save: (name: string, data: Buffer) => Promise<{ savedAs: string; path: string }>;
  homeFolder: string;
  /** Which first mate the window shows now; a change reads the controlled version again. */
  shown?: () => string;
  now?: () => number;
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The app's half of the interaction trail (docs/interaction-trail.md): it
 * stamps and keeps the window's notes, keeps its own record of each request
 * a press started under the press's correlation id, runs that request
 * inside the press's scope so the controlled home hears the same id, asks
 * the home about a press's target, and writes the export. Its one file is
 * `AppPaths.trailLogPath`.
 */
export class AppTrail {
  private readonly log: TrailLog;
  private readonly now: () => number;
  // i18n-exempt: a trail record's words, read in the exported file, never shown in the window
  private controlled: TrailControlled = { unread: "not read yet" };
  private controlledNext = 0;
  /** The first mate the window showed when `controlled` was last read. */
  private controlledOf: string | undefined;
  private reading = false;
  /** Each press's id whose request is still to come, by the window and channel its note named. */
  private readonly ahead = new Map<string, { id: TrailId; at: number }[]>();
  private readonly probed = new Set<string>();

  constructor(private readonly options: AppTrailOptions) {
    this.log = new TrailLog(options.path);
    this.now = options.now ?? Date.now;
    // Read before the first press, so its records name the controlled version.
    this.readControlled();
  }

  /** The stamp every record of this side carries now. */
  env(): TrailEnv {
    return trailEnvOf(this.options.self, this.controlled);
  }

  /** A window's note: kept with this app's stamp, and remembered when a request follows it. */
  note(sender: number, note: TrailNote): void {
    this.readControlled();
    this.log.write({ ...note, side: "window", env: this.env() });
    if (note.kind === "handler" && note.via === "call") {
      const key = `${sender} ${note.action}`;
      const queue = this.ahead.get(key) ?? [];
      queue.push({ id: note.id, at: this.now() });
      this.ahead.set(key, queue);
    }
    if ((note.kind === "interaction" || note.kind === "handler") && (note.card || note.task))
      this.probe(note.id, {
        ...(note.card ? { card: note.card } : {}),
        ...(note.task ? { task: note.task } : {}),
      });
  }

  /**
   * The press whose note came just before this request from the same
   * window: the bridge sends the note first on the same channel, so the
   * oldest note waiting for that window and channel is this request's.
   */
  take(sender: number, channel: string): TrailId | undefined {
    // Every request the window sends passes here, so a window started over
    // as another first mate's has its version read before its first press.
    this.readControlled();
    const key = `${sender} ${channel}`;
    const queue = this.ahead.get(key);
    if (!queue) return undefined;
    while (queue.length > 0 && this.now() - (queue[0]?.at ?? 0) > AHEAD_STALE_MS) queue.shift();
    const next = queue.shift();
    if (queue.length === 0) this.ahead.delete(key);
    return next?.id;
  }

  /** Runs a request a press started inside that press's scope, keeping when it came and how it ended. */
  async run<T>(id: TrailId, channel: string, work: () => Promise<T> | T): Promise<T> {
    this.write({ kind: "handler", id, at: this.now(), via: "call", action: channel });
    try {
      const answer = await asInteraction(id, work);
      this.write({
        kind: "outcome",
        id,
        at: this.now(),
        result: "success",
        // i18n-exempt: a trail record's words, read in the exported file, never shown in the window
        message: clip(`${channel} answered`),
        calls: 1,
      });
      return answer;
    } catch (error) {
      this.write({
        kind: "outcome",
        id,
        at: this.now(),
        result: "error",
        message: clip(`${channel}: ${messageOf(error)}`),
        calls: 1,
      });
      throw error;
    }
  }

  /**
   * The last `TRAIL_EXPORT_MINUTES` of this side's trail and the controlled
   * home's, as one time-ordered file in Downloads. A home out of reach, or
   * one that keeps no trail, leaves its records out and the file says why.
   */
  async export(): Promise<TrailExported & { path: string }> {
    const now = this.now();
    const since = now - TRAIL_EXPORT_MINUTES * 60_000;
    const own = readTrail(this.options.path, since);
    let home: TrailRecord[] = [];
    let homeMissing: string | undefined;
    try {
      const answer = (await this.options.dispatch("inf:trail:records", [since])) as {
        records: TrailRecord[];
      };
      home = answer.records;
    } catch (error) {
      homeMissing = clip(messageOf(error));
    }
    const records = withoutHomeFolder(
      [...own, ...home].sort((a, b) => a.at - b.at).slice(-TRAIL_EXPORT_MAX_RECORDS),
      this.options.homeFolder,
    );
    const file = {
      format: TRAIL_FORMAT,
      version: TRAIL_FORMAT_VERSION,
      exportedAt: new Date(now).toISOString(),
      minutes: TRAIL_EXPORT_MINUTES,
      env: this.env(),
      ...(homeMissing ? { homeMissing } : {}),
      records,
    };
    const saved = await this.options.save(
      `infinitary-trail-${fileStamp(new Date(now))}.json`,
      Buffer.from(`${JSON.stringify(file, null, 2)}\n`),
    );
    return {
      savedAs: saved.savedAs,
      path: saved.path,
      records: records.length,
      ...(homeMissing ? { homeMissing } : {}),
    };
  }

  private write(
    record:
      | Extract<TrailNote, { kind: "handler" | "outcome" }>
      | { kind: "snapshot"; id: TrailId; at: number; target: TrailTarget; home: TrailProbe },
  ): void {
    this.log.write({ ...record, side: "app", env: this.env() } as TrailRecord);
  }

  /**
   * Reads the controlled home's version again once the last reading is old,
   * or at once when the window shows another first mate: until that answers,
   * a record says it is being read rather than naming the one before.
   */
  private readControlled(): void {
    const shown = this.options.shown?.() ?? "";
    if (shown !== this.controlledOf) {
      if (this.controlledOf !== undefined)
        // i18n-exempt: a trail record's words, read in the exported file, never shown in the window
        this.controlled = { unread: "the window shows another first mate; reading its version" };
      this.controlledOf = shown;
      this.controlledNext = 0;
    }
    if (this.reading || this.now() < this.controlledNext) return;
    this.reading = true;
    this.options.dispatch("inf:app:healthcheck", []).then(
      (answer) => {
        if (this.controlledOf !== shown) {
          this.reading = false;
          this.readControlled();
          return;
        }
        const info = answer as { version: string; platform: string; protocolVersion: string };
        this.controlled = {
          app: clip(info.version, 64),
          contract: clip(info.protocolVersion, 32),
          platform: clip(info.platform, 32),
        };
        this.reading = false;
        this.controlledNext = this.now() + CONTROLLED_FRESH_MS;
      },
      (error: unknown) => {
        this.reading = false;
        if (this.controlledOf !== shown) {
          this.readControlled();
          return;
        }
        this.controlled = { unread: clip(messageOf(error)) };
        this.controlledNext = this.now() + CONTROLLED_RETRY_MS;
      },
    );
  }

  /** Asks the controlled home whether a press's target is there, once per press and target. */
  private probe(id: TrailId, target: TrailTarget): void {
    const key = `${id} ${target.card ?? ""} ${target.task ?? ""}`;
    if (this.probed.has(key)) return;
    if (this.probed.size >= PROBED_MOST) this.probed.clear();
    this.probed.add(key);
    void this.readProbe(target).then((home) =>
      this.write({ kind: "snapshot", id, at: this.now(), target, home }),
    );
  }

  private async readProbe(target: TrailTarget): Promise<TrailProbe> {
    let stack: { id: string; taskId?: string }[];
    try {
      stack = (await this.options.dispatch("inf:cards:list", [])) as typeof stack;
    } catch (error) {
      return { unread: clip(messageOf(error)) };
    }
    const ids = new Set(stack.map((card) => card.id));
    const probe: Extract<TrailProbe, { card?: unknown }> = {};
    if (target.card) probe.card = ids.has(target.card) ? "present" : "absent";
    if (!target.task) return probe;
    probe.taskCards = stack
      .filter((card) => card.taskId === target.task)
      .map((card) => card.id)
      .filter((cardId) => trailHookSchema.safeParse(cardId).success)
      .slice(0, 20);
    try {
      const detail = (await this.options.dispatch("inf:tasks:detail", [target.task])) as {
        waitingCardId?: string | null;
      };
      probe.task = "present";
      const waiting = detail.waitingCardId ?? null;
      probe.waitingCard = waiting && trailHookSchema.safeParse(waiting).success ? waiting : null;
      if (waiting) probe.waitingCardPresent = ids.has(waiting);
    } catch (error) {
      probe.taskUnread = clip(messageOf(error));
    }
    return probe;
  }
}

/** A file name's moment on this computer's clock to the second, such as `2026-12-10-140512`. */
function fileStamp(at: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
}
