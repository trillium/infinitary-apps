import { FRAME_BRIDGE_VERSION, type FrameMessage, type HostMessage } from "@shared/plugins/bridge";

type Box = { top: number; height: number };

export type FramePage = {
  post(message: HostMessage): void;
  /** The born document's id; undefined before its `ready` and once the frame is gone. */
  document(): string | undefined;
};

/**
 * Finding in the shown card for one frame (docs/keyboard.md, "Finding in the
 * shown card"): a read of the words the document shows, and the marks drawn
 * over the words of that read. Each answer is taken only for the read or mark
 * the window asked last, so a late one never stands for a newer one.
 */
export class FrameFindAsk {
  private seq = 0;
  private marks = 0;
  private finding?: {
    seq: number;
    read?: (text: string | undefined) => void;
    mark?: (box: Box | undefined) => void;
    markId?: number;
  };

  constructor(
    private readonly page: FramePage,
    private readonly timeoutMs: number,
  ) {}

  /**
   * The words the document shows, in reading order; undefined when the
   * document is not born or does not answer. Each read starts a new finding:
   * the marks that follow name the words of this read.
   */
  read(): Promise<{ seq: number; text: string } | undefined> {
    const document = this.page.document();
    if (!document) return Promise.resolve(undefined);
    this.finding?.read?.(undefined);
    this.finding?.mark?.(undefined);
    const seq = ++this.seq;
    return new Promise((resolve) => {
      const timer = globalThis.setTimeout(() => finish(undefined), this.timeoutMs);
      const finish = (text: string | undefined) => {
        globalThis.clearTimeout(timer);
        if (this.finding?.seq === seq) this.finding = { seq };
        resolve(text === undefined ? undefined : { seq, text });
      };
      this.finding = { seq, read: finish };
      this.page.post({ fm: FRAME_BRIDGE_VERSION, type: "find-read", document, seq });
    });
  }

  /**
   * Draws the matches of the read numbered `seq` - offsets into its words -
   * with `current` lit and its folded section open, and answers with the
   * current match's box in the document. No spans clears every match.
   */
  mark(seq: number, spans: [number, number][], current: number): Promise<Box | undefined> {
    const document = this.page.document();
    if (!document) return Promise.resolve(undefined);
    if (spans.length > 0 && this.finding?.seq !== seq) return Promise.resolve(undefined);
    this.finding?.mark?.(undefined);
    const mark = spans.length > 0 ? seq : ++this.seq;
    return new Promise((resolve) => {
      const timer = globalThis.setTimeout(() => finish(undefined), this.timeoutMs);
      const finish = (box: Box | undefined) => {
        globalThis.clearTimeout(timer);
        if (this.finding?.seq === mark && this.finding.mark === finish)
          this.finding = { seq: mark };
        resolve(box);
      };
      const markId = ++this.marks;
      this.finding = { seq: mark, mark: finish, markId };
      this.page.post({
        fm: FRAME_BRIDGE_VERSION,
        type: "find-mark",
        document,
        seq: mark,
        mark: markId,
        spans,
        current,
      });
    });
  }

  answer(message: Extract<FrameMessage, { type: "find-text" | "found" }>): void {
    if (message.type === "find-text") {
      if (this.finding?.seq === message.seq) this.finding.read?.(message.text);
      return;
    }
    if (this.finding?.seq === message.seq && this.finding.markId === message.mark)
      this.finding.mark?.(
        message.top !== undefined && message.height !== undefined
          ? { top: message.top, height: message.height }
          : undefined,
      );
  }
}
