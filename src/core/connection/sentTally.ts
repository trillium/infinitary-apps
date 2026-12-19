/** What the home wrote to one device under one kind of frame. */
export type SentKind = { bytes: number; frames: number };

/**
 * The bytes the home wrote to one device, by kind of frame: a numbered push
 * under its channel, and `result`, `live` or `other` for the rest. Nothing
 * else counted what filled a slow link's backlog, so a cut for being behind
 * could name no cause (docs/connection.md, "Pacing and liveness").
 */
export class SentTally {
  private readonly kinds = new Map<string, SentKind>();

  add(kind: string, bytes: number): void {
    const held = this.kinds.get(kind);
    if (held) {
      held.bytes += bytes;
      held.frames += 1;
    } else this.kinds.set(kind, { bytes, frames: 1 });
  }

  snapshot(): Record<string, SentKind> {
    return Object.fromEntries([...this.kinds].map(([kind, held]) => [kind, { ...held }]));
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
