import { describe, expect, it, vi } from "vitest";
import { FrameHatsAsk, type HatsSend, notifyHatsMoved, onHatsMoved } from "./frameHatsAsk";

/** Intent: FORK-25's plan part 2: the window takes a page's hat answer only for the read, place or act it asked, so a forged, late or mis-numbered answer changes nothing else. */

const placed = { type: "hats-placed", seq: 1, points: [] } as never;

describe("a frame's hat asks", () => {
  it("hands an answer of the kind asked to the ask of its number", async () => {
    const asks = new FrameHatsAsk();
    const seq = asks.next();
    const answer = asks.ask(seq, "hats-placed", () => asks.answer(placed));
    expect(await answer).toEqual(placed);
  });

  it("drops an answer of another kind or for another number", async () => {
    vi.useFakeTimers();
    try {
      const asks = new FrameHatsAsk();
      const seq = asks.next();
      const wrongKind = asks.ask(seq, "hats-acted", () => asks.answer(placed));
      asks.answer({ ...(placed as object), seq: 9 } as never);
      await vi.advanceTimersByTimeAsync(1_001);
      expect(await wrongKind).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads a page that never answers as silent, and a late answer changes nothing", async () => {
    vi.useFakeTimers();
    try {
      const asks = new FrameHatsAsk();
      const seq = asks.next();
      const silent = asks.ask(seq, "hats-placed", () => {});
      await vi.advanceTimersByTimeAsync(1_001);
      expect(await silent).toBeUndefined();
      expect(() => asks.answer(placed)).not.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets every waiting ask go with no answer when the frame is gone", async () => {
    const asks = new FrameHatsAsk();
    const waiting = asks.ask(asks.next(), "hats-placed", () => {});
    asks.clear();
    expect(await waiting).toBeUndefined();
  });

  it("reads, then names the read by its number in the place that follows, and says nothing to a frame with no document", async () => {
    const asks = new FrameHatsAsk();
    const sent: { type: string; seq: number }[] = [];
    const send: HatsSend = (message) => {
      sent.push(message as never);
      const { type, seq } = message as { type: string; seq: number };
      if (type === "hats-read")
        asks.answer({ type: "hats-lines", seq, lines: [], values: [] } as never);
    };
    const read = await asks.read(send, { left: 0, top: 0, right: 10, bottom: 10 }, null);
    expect(read).toEqual({ seq: 1, lines: [], values: [] });
    expect(sent.map((message) => message.type)).toEqual(["hats-read"]);
    expect(
      await asks.read(undefined, { left: 0, top: 0, right: 1, bottom: 1 }, null),
    ).toBeUndefined();
    expect(await asks.insert(undefined, "word")).toBeUndefined();
  });

  it("tells every listener that a page moved until it stops listening", () => {
    const heard = vi.fn();
    const stop = onHatsMoved(heard);
    notifyHatsMoved();
    stop();
    notifyHatsMoved();
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
