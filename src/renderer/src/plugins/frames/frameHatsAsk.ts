import type { FrameMessage, HostMessage } from "../../../../shared/plugins/bridge";

/** How long the window waits for a page's hat answer; the page is then read as silent. */
export const HATS_ANSWER_TIMEOUT_MS = 1_000;

type HatsKind = "hats-lines" | "hats-placed" | "hats-acted";

type HatsOut = Extract<
  HostMessage,
  { type: "hats-read" | "hats-place" | "hats-act" | "hats-space" | "annotate-selection" }
>;
/** Posts one hat message to the frame's page, which adds the frame's marker and document. */
export type HatsSend = (
  message: HatsOut extends infer M
    ? M extends unknown
      ? Omit<M, "fm" | "document">
      : never
    : never,
) => void;
type ActAsk = Omit<Extract<HostMessage, { type: "hats-act" }>, "fm" | "type" | "document">;

/**
 * Take or follow from a hat the phone drew over a card body's own words
 * (docs/hats.md, "On the iPhone"): the word the phone read there and where its
 * hat sits, in the phones' card page's pixels, which are the body view's points.
 */
export type HatAsk = { act: "take" | "follow"; x: number; y: number; word: string };
/** The bridge's answer (`hats-acted`); `moved` also when the page shows no such word there or does not answer. */
export type HatResult = "done" | "moved" | "none" | "locked";

/**
 * The hat messages' round trips for one frame (docs/hats.md, "Cards and
 * panels"): each ask waits for the answer of its own kind and sequence number,
 * so a forged or late answer changes nothing else.
 */
export type HatsView = { left: number; top: number; right: number; bottom: number };
export type HatsEmpty = "name" | "tag" | "bare";
/** What a read takes besides the way to send: the part of the frame that shows, and how a box with no hint is named. */
export type HatsRead = [view: HatsView, leading: number | null, empty?: HatsEmpty];

export class FrameHatsAsk {
  private seq = 0;
  /** The number of the read the page last answered: rectangles kept for a flash or highlight are dropped once the page has read again (`cardRectsNow`). */
  lastRead = 0;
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

  /**
   * The lines of words the page shows inside `view`, with the number the next
   * place and act name this read by; the page first sets `leading`, Line
   * height for hats' spacing or null for its own (docs/hats.md).
   */
  async read(
    send: HatsSend | undefined,
    view: HatsView,
    leading: number | null,
    empty?: HatsEmpty,
  ) {
    if (!send) return undefined;
    const seq = this.next();
    const answer = await this.ask(seq, "hats-lines", () =>
      send({ type: "hats-read", seq, view, leading, ...(empty ? { empty } : {}) }),
    );
    if (answer) this.lastRead = seq;
    return answer
      ? { seq, lines: answer.lines, values: answer.values, cursor: answer.cursor }
      : undefined;
  }

  async place(send: HatsSend | undefined, seq: number, at: [number, number][]) {
    if (!send) return undefined;
    return (await this.ask(seq, "hats-placed", () => send({ type: "hats-place", seq, at })))
      ?.points;
  }

  /** The rectangles of each `[line, from, to]` of a read, in the page's pixels. */
  async measure(send: HatsSend | undefined, seq: number, at: [number, number, number][]) {
    if (!send) return undefined;
    return (await this.ask(seq, "hats-placed", () => send({ type: "hats-place", seq, at })))?.boxes;
  }

  async act(send: HatsSend | undefined, ask: ActAsk) {
    if (!send) return undefined;
    return (await this.ask(ask.seq, "hats-acted", () => send({ type: "hats-act", ...ask })))
      ?.result;
  }

  async insert(send: HatsSend | undefined, text: string) {
    return this.act(send, {
      seq: this.next(),
      act: "insert",
      line: 0,
      from: 0,
      to: 0,
      word: text,
      text,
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

const movers = new Set<() => void>();

/** Calls `heard` whenever a frame's page says it scrolled or changed since the window read its hats; returns the way to stop. */
export function onHatsMoved(heard: () => void): () => void {
  movers.add(heard);
  return () => movers.delete(heard);
}

export function notifyHatsMoved(): void {
  for (const heard of [...movers]) heard();
}
