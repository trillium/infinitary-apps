import { TRAIL_SETTLE_MS, type TrailNote, type TrailWindowState } from "@shared/interactionTrail";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTrail } from "./trail";

/**
 * The window bridge's half of the interaction trail (the captain's build
 * request, items 1 to 5): a press, the requests it started, how it ended,
 * the errors tied to it, and the one id the app reads off the note that
 * comes just before each request. The motivating press is Show the card,
 * whose pointing answers `false` when the card is not in the window.
 */

const PRESS_ID = "3f9a0c1e7b2d4a68";
const CARD = "c-81d2";
const STATE: TrailWindowState = {
  view: "home",
  cards: 3,
  listOpen: false,
  target: "not-in-window",
};
const PRESS = {
  via: "frame" as const,
  element: "button[data-inf-action=show-card]",
  card: CARD,
  state: STATE,
};

type Sent = { channel: string; args: unknown[] };

function bridge(answer: (channel: string) => Promise<unknown> = async () => ({ ok: true })) {
  let clock = 1_000;
  const sent: Sent[] = [];
  const invoke = (channel: string, ...args: unknown[]) => {
    sent.push({ channel, args });
    return channel === "inf:trail:note" ? Promise.resolve({ ok: true }) : answer(channel);
  };
  const trail = createTrail(
    invoke,
    () => clock,
    () => PRESS_ID,
  );
  return {
    ...trail,
    traced: trail.trace(invoke),
    sent,
    notes: () =>
      sent
        .filter((entry) => entry.channel === "inf:trail:note")
        .map((entry) => entry.args[0] as TrailNote),
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

/** Lets each answered request's handlers run. */
const answered = () => new Promise<void>((done) => setImmediate(done));

afterEach(() => {
  vi.useRealTimers();
});

describe("a press in the window", () => {
  it("sends its handler note just before the request it started, so the app reads the same id", async () => {
    const window = bridge();
    const id = window.page.begin(PRESS);
    await window.traced("inf:cards:act", { cardId: CARD, actionId: "show" });
    expect(id).toBe(PRESS_ID);
    expect(window.sent.map((entry) => entry.channel)).toEqual([
      "inf:trail:note",
      "inf:trail:note",
      "inf:cards:act",
    ]);
    expect(window.notes()).toEqual([
      { kind: "interaction", id: PRESS_ID, at: 1_000, ...PRESS },
      { kind: "handler", id: PRESS_ID, at: 1_000, via: "call", action: "inf:cards:act" },
    ]);
  });

  it("leaves a request untagged once the press's second has passed", async () => {
    const window = bridge();
    window.page.begin(PRESS);
    window.advance(TRAIL_SETTLE_MS + 1);
    await window.traced("inf:cards:list");
    expect(window.sent.map((entry) => entry.channel)).toEqual(["inf:trail:note", "inf:cards:list"]);
  });

  it("ends as a no-op when its pointing declined and nothing in the window changed", async () => {
    const window = bridge();
    const id = window.page.begin(PRESS);
    const token = window.page.frameStep(id, "point.openTask", { card: CARD });
    expect(token).not.toBeNull();
    window.page.frameDone(token as string, { ok: true, declined: true });
    window.page.settle(id, { changed: false, state: STATE });
    await answered();
    expect(window.notes().at(-1)).toEqual({
      kind: "outcome",
      id: PRESS_ID,
      at: 1_000,
      result: "no-op",
      message: "point.openTask answered false and nothing in the window changed",
      calls: 1,
      state: STATE,
    });
  });

  // Item 7: a press on a panel knows only the frame around it, so the card
  // its Show the card names, and whether the window holds it, ride the handler.
  it("keeps a frame action's card and what the window showed of it on the handler record", () => {
    const window = bridge();
    const id = window.page.begin({ via: "frame", element: "button", panel: "tasks", state: STATE });
    window.page.frameStep(id, "point.showCard", { card: CARD }, STATE);
    expect(window.notes().at(-1)).toEqual({
      kind: "handler",
      id: PRESS_ID,
      at: 1_000,
      via: "frame",
      action: "point.showCard",
      card: CARD,
      state: STATE,
    });
  });

  it("ties a failed request's error and stack to the press and ends it as an error", async () => {
    const window = bridge(async () => {
      throw new Error("No card with that id");
    });
    const id = window.page.begin(PRESS);
    await expect(window.traced("inf:cards:act", { cardId: CARD })).rejects.toThrow(
      "No card with that id",
    );
    window.page.settle(id, { changed: false, state: STATE });
    await answered();
    const [error] = window.notes().filter((note) => note.kind === "error");
    expect(error).toMatchObject({
      kind: "error",
      id: PRESS_ID,
      message: "inf:cards:act: No card with that id",
    });
    expect(error?.kind === "error" && error.stack).toContain("No card with that id");
    expect(window.notes().at(-1)).toMatchObject({
      kind: "outcome",
      result: "error",
      message: "inf:cards:act: No card with that id",
      calls: 1,
    });
  });

  it("writes its outcome only once every request it started has answered", async () => {
    let answer: (value: unknown) => void = () => {};
    const window = bridge(() => new Promise((done) => (answer = done)));
    const id = window.page.begin(PRESS);
    const asked = window.traced("inf:tasks:detail", "FORK-104");
    window.page.settle(id, { changed: false, state: STATE });
    await answered();
    expect(window.notes().some((note) => note.kind === "outcome")).toBe(false);
    answer({ id: "FORK-104" });
    await asked;
    await answered();
    expect(window.notes().at(-1)).toMatchObject({
      kind: "outcome",
      result: "success",
      message: "inf:tasks:detail answered",
    });
  });

  it("ends as an error when a request is still unanswered 30 seconds after the press", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const window = bridge(() => new Promise(() => {}));
    const id = window.page.begin(PRESS);
    void window.traced("inf:cards:act", { cardId: CARD });
    window.page.settle(id, { changed: false, state: STATE });
    vi.advanceTimersByTime(30_000);
    expect(window.notes().at(-1)).toMatchObject({
      kind: "outcome",
      result: "error",
      message: "a request was still unanswered 30 s after the press",
    });
  });
});

describe("an error the window raises", () => {
  it("joins the press settling now", () => {
    const window = bridge();
    window.page.begin(PRESS);
    window.page.error("Cannot read properties of undefined (reading 'id')", "TypeError: at show");
    expect(window.notes().at(-1)).toEqual({
      kind: "error",
      id: PRESS_ID,
      at: 1_000,
      message: "Cannot read properties of undefined (reading 'id')",
      stack: "TypeError: at show",
    });
  });

  it("says how long after the last press it came when no press is settling", () => {
    const window = bridge();
    window.page.begin(PRESS);
    window.advance(4_000);
    window.page.error("ResizeObserver loop limit exceeded");
    expect(window.notes().at(-1)).toEqual({
      kind: "error",
      at: 5_000,
      message: "ResizeObserver loop limit exceeded",
      sinceLastPressMs: 4_000,
    });
  });
});
