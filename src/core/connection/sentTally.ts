/** What the home wrote to one device under one kind of frame. */
type SentKind = { bytes: number; frames: number };

/**
 * The bytes the outbox wrote to one device, by kind of frame: a numbered push
 * under its channel, and `result`, `live`, `order` or `other` for the rest. Nothing
 * else counted what filled a slow link's backlog, so a cut for being behind
 * could name no cause (docs/connection.md, "Pacing and liveness").
 */
export class SentTally {
  private readonly kinds = new Map<string, SentKind>();

  /** Counts a written piece of `bytes`; `ends` says it finished its frame, which counts as one frame. */
  add(kind: string, bytes: number, ends: boolean): void {
    const held = this.kinds.get(kind) ?? { bytes: 0, frames: 0 };
    held.bytes += bytes;
    if (ends) held.frames += 1;
    this.kinds.set(kind, held);
  }

  /** The `count` kinds that took the most bytes, largest first, as one line of words. */
  top(count: number): string {
    const largest = [...this.kinds].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, count);
    // i18n-exempt: a log line for the developer, never shown to a person
    if (!largest.length) return "nothing sent";
    // i18n-exempt: a log line for the developer, never shown to a person
    return largest
      .map(
        ([kind, held]) =>
          `${kind} ${(held.bytes / (1024 * 1024)).toFixed(1)} MiB in ${held.frames} frames`,
      )
      .join(", ");
  }
}
