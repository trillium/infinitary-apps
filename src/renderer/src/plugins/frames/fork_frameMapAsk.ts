import type { FrameMapSketch } from "../../../../shared/plugins/fork_frameMapSketch";

/** How long the window waits for a page's sketch; the page is then read as silent. */
export const MAP_ANSWER_TIMEOUT_MS = 1_000;

/** Posts the window's `map-read` to the frame's page, or answers false while the frame has no page to ask. */
export type MapSend = (message: { type: "map-read"; seq: number }) => boolean;

/**
 * The card mini-map's round trips for one frame (docs/renderer.md, "The card
 * mini-map"): each read waits for the sketch of its own number, so a forged
 * or late answer changes nothing else, and `map-moved` from the page, or a
 * new page in the frame, tells whoever follows this frame to read again.
 */
export class FrameMapAsk {
  private seq = 0;
  private readonly waiting = new Map<number, (sketch: FrameMapSketch | undefined) => void>();
  private readonly followers = new Set<() => void>();

  constructor(private readonly send: MapSend) {}

  read(): Promise<FrameMapSketch | undefined> {
    const seq = ++this.seq;
    return new Promise((resolve) => {
      const finish = (sketch: FrameMapSketch | undefined) => {
        globalThis.clearTimeout(timer);
        this.waiting.delete(seq);
        resolve(sketch);
      };
      const timer = globalThis.setTimeout(() => finish(undefined), MAP_ANSWER_TIMEOUT_MS);
      this.waiting.set(seq, finish);
      if (!this.send({ type: "map-read", seq })) finish(undefined);
    });
  }

  /** Hands a page's sketch to the read of its number, if one is waiting. */
  answer(seq: number, sketch: FrameMapSketch): void {
    this.waiting.get(seq)?.(sketch);
  }

  /** The page changed, or a new one was born in the frame. */
  moved(): void {
    for (const follower of [...this.followers]) follower();
  }

  /** Calls `follower` each time the page changes; returns the release. */
  follow(follower: () => void): () => void {
    this.followers.add(follower);
    return () => {
      this.followers.delete(follower);
    };
  }

  /** Lets every waiting read go with no answer, as when the frame is gone. */
  clear(): void {
    for (const finish of [...this.waiting.values()]) finish(undefined);
  }
}
