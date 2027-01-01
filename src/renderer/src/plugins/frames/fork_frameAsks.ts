import type { FrameHeading } from "@shared/plugins/fork_frameHeadings";

/**
 * One frame's numbered asks of one kind, several at once: each waits for the
 * answer of its own number, so a forged or late answer changes nothing else,
 * and ends with none when the page is silent for `waitMs`.
 */
export class FrameAsks<Answer> {
  private seq = 0;
  private readonly waiting = new Map<number, (answer: Answer | undefined) => void>();

  constructor(
    /** Posts the ask of that number, or answers false while the frame has no page to ask. */
    private readonly send: (seq: number) => boolean,
    private readonly waitMs: number,
  ) {}

  ask(): Promise<Answer | undefined> {
    const seq = ++this.seq;
    return new Promise((resolve) => {
      const finish = (answer: Answer | undefined) => {
        globalThis.clearTimeout(timer);
        this.waiting.delete(seq);
        resolve(answer);
      };
      const timer = globalThis.setTimeout(() => finish(undefined), this.waitMs);
      this.waiting.set(seq, finish);
      if (!this.send(seq)) finish(undefined);
    });
  }

  /** Hands a page's answer to the ask of its number, if one is waiting. */
  answer(seq: number, answer: Answer): void {
    this.waiting.get(seq)?.(answer);
  }

  /** Lets every waiting ask go with no answer, as when the frame is gone. */
  clear(): void {
    for (const finish of [...this.waiting.values()]) finish(undefined);
  }
}

/** Posts an ask to the frame's page, or answers false while the frame has none. */
export type PageAsk = (message: { type: "map-read" | "headings-read"; seq: number }) => boolean;

/** How long the window waits for a page's headings; the page is then read as silent. */
const HEADINGS_ANSWER_TIMEOUT_MS = 1_000;

/** Reads of a page's headings that leave its finding alone (docs/screens.md, "Moving what a screen shows"). */
export class FrameHeadingsAsk extends FrameAsks<FrameHeading[]> {
  constructor(send: PageAsk) {
    super((seq) => send({ type: "headings-read", seq }), HEADINGS_ANSWER_TIMEOUT_MS);
  }
}
