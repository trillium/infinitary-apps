import type { FrameMessage, HostMessage } from "@shared/plugins/bridge";
import { anonMask, anonOn, onAnonChange } from "./anonState";

type AnonOut = Extract<HostMessage, { type: "anon" | "anon-mark" }>;
/** Posts one anon message to the frame's page, which adds the frame's marker and document. */
export type AnonSend = (
  message: AnonOut extends infer M
    ? M extends unknown
      ? Omit<M, "fm" | "document">
      : never
    : never,
) => void;

/**
 * Anon mode for one card's or panel's frame (docs/fork_anon-mode.md, "Cards and
 * panels"): each document the frame is born with hears on or off, and again
 * when the names anon mode hides change, and every text it hands out comes
 * back as anon mode shows it. The names never leave the window: the page
 * gets back only the texts that read otherwise. `waiting` tells the mount to
 * keep the frame unseen from a document's birth while anon mode is on until
 * the page wrote its first answer, as it may have drawn before it heard.
 */
export class FrameAnon {
  private send: AnonSend | undefined;
  private stop: (() => void) | null = null;

  constructor(private readonly waiting: (waiting: boolean) => void) {}

  /**
   * A new document is about to load in the frame: it stays unseen from its
   * first paint while anon mode is on, since it may draw before it is born
   * and hears anon mode.
   */
  expect(): void {
    this.waiting(anonOn());
  }

  /** A document of the frame was born and speaks through `send`. */
  born(send: AnonSend | undefined): void {
    this.send = send;
    this.stop ??= onAnonChange(() => this.tell(false));
    this.tell(true);
  }

  private tell(birth: boolean): void {
    const on = anonOn();
    if (!this.send) {
      this.waiting(false);
      return;
    }
    if (on) {
      if (birth) this.waiting(true);
      this.send({ type: "anon", on: true });
    } else {
      this.waiting(false);
      if (!birth) this.send({ type: "anon", on: false });
    }
  }

  /** The page's texts, answered with those that read otherwise in anon mode. */
  answer(message: Extract<FrameMessage, { type: "anon-text" }>): void {
    if (!this.send) return;
    const edits: [number, string][] = [];
    message.texts.forEach((text, index) => {
      const shown = anonMask(text);
      if (shown !== text) edits.push([index, shown]);
    });
    this.send({ type: "anon-mark", seq: message.seq, edits });
  }

  /** The page wrote an answer: what it draws reads as anon mode shows it. */
  marked(): void {
    this.waiting(false);
  }

  clear(): void {
    this.stop?.();
    this.stop = null;
    this.send = undefined;
    this.waiting(false);
  }
}
