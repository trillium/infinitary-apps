import {
  FRAME_BRIDGE_VERSION,
  type FrameMessage,
  type FrameReadLines,
  type HostMessage,
} from "@shared/plugins/bridge";

/** Where a frame's reading messages go. */
type FramePage = {
  post(message: HostMessage): void;
  /** The born document's id; undefined before its `ready` and once the frame is gone. */
  document(): string | undefined;
};

/**
 * Reading a card aloud for one frame (docs/card-authoring.md, "Reading a card
 * aloud"): the read of the body's lines, and whether the host reads this mount
 * aloud now, told again to each document born while it does.
 */
export class FrameReadAloud {
  private seq = 0;
  private waiter?: { seq: number; done: (read: FrameReadLines | undefined) => void };
  private on = false;

  constructor(
    private readonly page: FramePage,
    private readonly timeoutMs: number,
  ) {}

  /**
   * The body's lines to read aloud, in drawn order by the shared reading
   * rule, and the document's language; undefined when the document is not
   * born or does not answer. A click on a line names it by its place in the
   * latest read.
   */
  lines(): Promise<FrameReadLines | undefined> {
    const document = this.page.document();
    if (!document) return Promise.resolve(undefined);
    this.waiter?.done(undefined);
    const seq = ++this.seq;
    return new Promise((resolve) => {
      const timer = globalThis.setTimeout(() => done(undefined), this.timeoutMs);
      const done = (read: FrameReadLines | undefined) => {
        globalThis.clearTimeout(timer);
        if (this.waiter?.seq === seq) this.waiter = undefined;
        resolve(read);
      };
      this.waiter = { seq, done };
      this.page.post({ fm: FRAME_BRIDGE_VERSION, type: "read", document, seq });
    });
  }

  /** Whether the host reads this mount aloud now: only then does a click on a body line come back. */
  set(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.tell();
  }

  /** A document is born: while the host reads aloud, it hears so before any click. */
  born(): void {
    if (this.on) this.tell();
  }

  answer(
    message: Extract<FrameMessage, { type: "read-lines" | "read-jump" }>,
    onJump: ((line: number) => void) | undefined,
  ): void {
    if (message.type === "read-lines") {
      if (this.waiter?.seq === message.seq)
        this.waiter.done({ lines: message.lines, language: message.language });
    } else if (this.on) onJump?.(message.line);
  }

  private tell(): void {
    const document = this.page.document();
    if (document)
      this.page.post({ fm: FRAME_BRIDGE_VERSION, type: "reading", document, on: this.on });
  }
}
