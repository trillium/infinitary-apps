import { createHash, randomUUID } from "node:crypto";
import type { ConnectorStore } from "./store";

/**
 * What tells a subscribed service its resource changed (docs/connector.md,
 * "Resources"). Each push that can change a resource marks the subscribed
 * resources it reaches; a short while later each is read again and its
 * digest compared, so a push that changed nothing a resource shows sends
 * nothing. A changed resource waits for each subscribed session's next
 * listen, which the launcher keeps open beside its client; a session whose
 * service does not hear now, such as one paused, is told once it hears again.
 */

/**
 * Which resources each push can change. The conversation names each card by
 * its current title and holds the captain's presses and the lines typed under
 * cards (src/core/storage/conversationRead.ts), so both card pushes reach it.
 */
const REACHES: Record<string, (uri: string) => boolean> = {
  "inf:cards": (uri) =>
    uri === "infinitary://cards" ||
    uri === "infinitary://conversation" ||
    uri.startsWith("infinitary://card/"),
  "inf:cards:thread": (uri) =>
    uri === "infinitary://conversation" || uri.startsWith("infinitary://card/"),
  // A first mate reply, and a report's line on the feed.
  "inf:event": (uri) => uri === "infinitary://conversation" || uri.startsWith("infinitary://task/"),
  "inf:tasks": (uri) => uri.startsWith("infinitary://task/"),
  "inf:tasks:delta": (uri) => uri.startsWith("infinitary://task/"),
};

/** How long pushes gather before the resources they reached are read again. */
const GATHER_MS = 250;
/** How long after a failed round the next one reads its changes again, with no push needed. */
const RETRY_FIRST_MS = 2_000;
/** The longest a round that keeps failing waits before the next; as the launcher's listen backoff. */
const RETRY_CEILING_MS = 60_000;
/** How long one listen may wait: inside the minute a command process is given, as `watch`. */
export const LISTEN_WAIT_CEILING_MS = 50_000;
/** Ended sessions remembered, so a listen that reaches the app after its launcher's end answers at once. */
const ENDED_KEPT = 256;

export type ResourceWatchOptions = {
  store: Pick<ConnectorStore, "subscriptions" | "heardFrom" | "closeSession">;
  /**
   * A resource's value as its tool answers it, a refusal included, such as a
   * card that is gone. A throw is a read that failed: the resource keeps the
   * value it had and is read again on the next round.
   */
  read: (uri: string) => Promise<unknown>;
  /** Whether a service hears updates now: connected, not paused, allowed to read, and not limited to one project. */
  hears: (service: string) => boolean;
  gatherMs?: number;
  retryMs?: number;
};

const keyOf = (service: string, session: string) => `${service}\n${session}`;

function digestOf(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(value) ?? "null")
    .digest("hex");
}

export class ResourceWatch {
  /** This run of the core: a listen that names another run's missed what changed between. */
  readonly epoch = randomUUID();
  private readonly digests = new Map<string, string>();
  private readonly due = new Map<string, Set<string>>();
  /** Changes for sessions whose service did not hear when they came, told when it hears again. */
  private readonly missed = new Map<string, Set<string>>();
  private readonly waiting = new Map<string, Set<() => void>>();
  private readonly marked = new Set<string>();
  private readonly ended = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether the waiting round is a failed round's retry, which a push brings forward. */
  private retrying = false;
  private reading: Promise<void> = Promise.resolve();
  /** Failed rounds in a row, and the last one's error, until a round passes. */
  private failures = 0;
  private failure: string | undefined;
  private closed = false;

  constructor(private readonly options: ResourceWatchOptions) {}

  /** Every kept subscription's value now, so a change after the core started is heard. */
  start(): void {
    for (const one of this.options.store.subscriptions())
      for (const uri of one.uris) this.marked.add(uri);
    this.gather();
  }

  /** A subscribe read the resource: its value now is what a change is measured from. */
  seen(uri: string, value: unknown): void {
    this.digests.set(uri, digestOf(value));
  }

  /** One push the core sent. */
  pushed(channel: string): void {
    const reaches = REACHES[channel];
    if (!reaches || this.closed) return;
    for (const one of this.options.store.subscriptions())
      for (const uri of one.uris) if (reaches(uri)) this.marked.add(uri);
    if (this.marked.size > 0) this.gather();
  }

  private gather(): void {
    if (this.closed || (this.timer && !this.retrying)) return;
    // A push while a failed round waits for its retry is read as soon as it
    // would be with no failure.
    clearTimeout(this.timer);
    this.round(this.options.gatherMs ?? GATHER_MS, false);
  }

  private round(waitMs: number, retrying: boolean): void {
    this.retrying = retrying;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.retrying = false;
      // One read round at a time, so two rounds never race on a digest. A round
      // that throws ends there: left rejected, the chain would skip every later one.
      this.reading = this.reading
        .then(() => this.readMarked())
        .then(() => {
          this.failures = 0;
          this.failure = undefined;
        })
        .catch((error: unknown) => {
          const failure = error instanceof Error ? error.message : String(error);
          // A round that keeps failing is retried: its error is written once,
          // not on every retry.
          if (failure !== this.failure)
            console.warn(`[connector] a resource watch round failed: ${failure}`);
          this.failure = failure;
          this.failures += 1;
          // The round marked its untold changes again, and no push may come to
          // read them. A round already waiting, a push's, reads them sooner.
          if (this.marked.size === 0 || this.timer || this.closed) return;
          const first = this.options.retryMs ?? RETRY_FIRST_MS;
          this.round(Math.min(RETRY_CEILING_MS, first * 2 ** (this.failures - 1)), true);
        });
    }, waitMs);
    this.timer.unref?.();
  }

  private async readMarked(): Promise<void> {
    const uris = [...this.marked];
    this.marked.clear();
    /** Each changed resource and the digest it had before this round. */
    const changed = new Map<string, string>();
    let failed: unknown;
    for (const uri of uris) {
      let digest: string;
      try {
        digest = digestOf(await this.options.read(uri));
      } catch (error) {
        // Measured against a failed read, an unchanged resource would be told
        // twice, at the failure and at the next good read.
        this.marked.add(uri);
        failed ??= error;
        continue;
      }
      const before = this.digests.get(uri);
      this.digests.set(uri, digest);
      // No value before is a baseline, such as the first read after a start.
      if (before !== undefined && before !== digest) changed.set(uri, before);
    }
    if (changed.size > 0) this.tellOrMark(changed);
    if (failed !== undefined) throw failed;
  }

  private tellOrMark(changed: Map<string, string>): void {
    try {
      this.tell([...changed.keys()]);
    } catch (error) {
      // With its new digest kept, an untold change would wait for the resource's
      // next change: put back the digest from before and mark it, so the next round tells it.
      for (const [uri, before] of changed) {
        this.digests.set(uri, before);
        this.marked.add(uri);
      }
      throw error;
    }
  }

  private tell(uris: string[]): void {
    // Whether each session hears is asked before any is told, so a throw
    // leaves none told and the next round tells each once.
    const sessions = this.options.store
      .subscriptions()
      .map((one) => ({ ...one, hearing: this.options.hears(one.service) }));
    for (const one of sessions) {
      const hit = one.uris.filter((uri) => uris.includes(uri));
      if (hit.length === 0) continue;
      const key = keyOf(one.service, one.session);
      if (!one.hearing) {
        this.add(this.missed, key, hit);
        continue;
      }
      this.add(this.due, key, hit);
      this.wake(key);
    }
  }

  private add(to: Map<string, Set<string>>, key: string, uris: Iterable<string>): void {
    const kept = to.get(key) ?? new Set<string>();
    for (const uri of uris) kept.add(uri);
    to.set(key, kept);
  }

  private wake(key: string): void {
    for (const wake of [...(this.waiting.get(key) ?? [])]) wake();
  }

  /**
   * A service may hear again, such as one resumed or allowed: a listen already
   * waiting answers now with what its session missed, not when its wait ends.
   */
  hearsAgain(service: string): void {
    if (!this.options.hears(service)) return;
    for (const key of [...this.missed.keys()])
      if (key.startsWith(keyOf(service, ""))) this.wake(key);
  }

  /**
   * One listen of a session's launcher: the resources that changed since its
   * last, at once when any did, else after the next change or `waitMs`. A
   * listen naming another run of the core hears every resource it subscribed
   * to, since a change while the core was away was never read.
   */
  async listen(
    service: string,
    session: string,
    request: { since?: string; waitMs: number },
  ): Promise<string[]> {
    const key = keyOf(service, session);
    if (this.ended.has(key)) return [];
    this.options.store.heardFrom(service, session);
    if (request.since !== undefined && request.since !== this.epoch) {
      const kept = this.options.store
        .subscriptions()
        .find((one) => one.service === service && one.session === session);
      if (kept) {
        this.add(this.due, key, kept.uris);
        for (const uri of kept.uris) if (!this.digests.has(uri)) this.marked.add(uri);
        this.gather();
      }
    }
    const take = (): string[] => {
      // Asked before the changes are taken, so a throw leaves them for the next listen.
      const hearing = this.options.hears(service);
      const kept = this.options.store
        .subscriptions()
        .find((one) => one.service === service && one.session === session);
      const due = [...(this.due.get(key) ?? [])];
      this.due.delete(key);
      if (!hearing) {
        this.add(this.missed, key, due);
        return [];
      }
      // A service can hear again with no resume, such as one allowed again,
      // so what its session missed goes with this listen.
      const missed = [...(this.missed.get(key) ?? [])];
      this.missed.delete(key);
      return [...new Set([...due, ...missed])].filter((uri) => kept?.uris.includes(uri));
    };
    const ready = () =>
      (this.due.get(key)?.size ?? 0) > 0 ||
      ((this.missed.get(key)?.size ?? 0) > 0 && this.options.hears(service));
    if (!ready() && !this.closed) {
      const waitMs = Math.max(0, Math.min(LISTEN_WAIT_CEILING_MS, request.waitMs));
      await new Promise<void>((resolve) => {
        const wakes = this.waiting.get(key) ?? new Set<() => void>();
        this.waiting.set(key, wakes);
        const done = () => {
          clearTimeout(timer);
          wakes.delete(done);
          if (wakes.size === 0) this.waiting.delete(key);
          resolve();
        };
        const timer = setTimeout(done, waitMs);
        wakes.add(done);
      });
    }
    return take();
  }

  /** The session's launcher stopped: its subscriptions go, and its waiting listen answers now. */
  end(service: string, session: string): void {
    const key = keyOf(service, session);
    this.options.store.closeSession(service, session);
    this.due.delete(key);
    this.missed.delete(key);
    this.ended.add(key);
    if (this.ended.size > ENDED_KEPT) this.ended.delete(this.ended.values().next().value as string);
    this.wake(key);
  }

  /** The core stops: every waiting listen answers now, and nothing is read again. */
  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    for (const wakes of [...this.waiting.values()]) for (const wake of [...wakes]) wake();
  }
}
