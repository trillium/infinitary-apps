import type { FrameMapSketch } from "../../../../shared/plugins/fork_frameMapSketch";
import { FrameAsks } from "./fork_frameAsks";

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
  private readonly sketches: FrameAsks<FrameMapSketch>;
  private readonly followers = new Set<() => void>();

  constructor(send: MapSend) {
    this.sketches = new FrameAsks((seq) => send({ type: "map-read", seq }), MAP_ANSWER_TIMEOUT_MS);
  }

  read(): Promise<FrameMapSketch | undefined> {
    return this.sketches.ask();
  }

  /** Hands a page's sketch to the read of its number, if one is waiting. */
  answer(seq: number, sketch: FrameMapSketch): void {
    this.sketches.answer(seq, sketch);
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
    this.sketches.clear();
  }
}
