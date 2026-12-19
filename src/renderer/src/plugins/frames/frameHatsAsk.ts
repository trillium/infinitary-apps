import type { FrameMessage } from "../../../../shared/plugins/bridge";

/** How long the window waits for a page's hat answer; the page is then read as silent. */
export const HATS_ANSWER_TIMEOUT_MS = 1_000;

type HatsKind = "hats-lines" | "hats-placed" | "hats-acted";

/**
 * The hat messages' round trips for one frame (docs/hats.md, "Cards and
 * panels"): each ask waits for the answer of its own kind and sequence number,
 * so a forged or late answer changes nothing else.
 */
export class FrameHatsAsk {
  private seq = 0;
  private readonly waiting = new Map<number, (answer: unknown) => void>();

  next(): number {
    return ++this.seq;
  }

  ask<Kind extends HatsKind>(
    seq: number,
    kind: Kind,
    send: () => void,
  ): Promise<Extract<FrameMessage, { type: Kind }> | undefined> {
    return new Promise((resolve) => {
      const finish = (answer: unknown) => {
        globalThis.clearTimeout(timer);
        if (this.waiting.get(seq) === finish) this.waiting.delete(seq);
        resolve(
          (answer as { type?: string } | undefined)?.type === kind
            ? (answer as Extract<FrameMessage, { type: Kind }>)
            : undefined,
        );
      };
      const timer = globalThis.setTimeout(() => finish(undefined), HATS_ANSWER_TIMEOUT_MS);
      this.waiting.get(seq)?.(undefined);
      this.waiting.set(seq, finish);
      send();
    });
  }

  /** Hands a page's answer to the ask for its sequence number, if one is waiting. */
  answer(message: FrameMessage & { seq: number }): void {
    this.waiting.get(message.seq)?.(message);
  }

  /** Lets every waiting ask go with no answer, as when the frame is gone. */
  clear(): void {
    for (const finish of [...this.waiting.values()]) finish(undefined);
  }
}
