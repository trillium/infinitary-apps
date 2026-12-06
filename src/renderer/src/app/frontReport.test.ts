/**
 * What a window tells the home it shows (docs/devices.md, "What is in front
 * of the captain"): `inf:view:front` goes whenever the shown entry, being in
 * front, someone being there or a touch changes, and only to a home that
 * lists `view-front`.
 */
import type { Card } from "@shared/cards";
import type { FrontReport } from "@shared/viewFront";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePresence } from "../ambient/presence";
import {
  type FrontPage,
  frontShows,
  startFrontReport,
  TOUCH_REPORT_EVERY_MS,
  windowPage,
} from "./frontReport";
import { useShellStore } from "./store";

const card = (id: string): Card =>
  ({ id, lifecycleId: "life-1", offerId: "offer-1", title: id, actions: [] }) as unknown as Card;

function shell(over: Record<string, unknown>) {
  useShellStore.setState({
    view: "home",
    cardView: "stack",
    cardIndex: 0,
    heldBackCardIds: [],
    records: [],
    cards: [],
    ...over,
  } as never);
}

describe("frontShows", () => {
  afterEach(() => useShellStore.setState(useShellStore.getInitialState()));

  it("tells apart a card, a past card, a task's tab, the conversation, a panel and nothing", () => {
    const read = () => frontShows(useShellStore.getState());
    shell({});
    expect(read()).toEqual({ kind: "nothing" });
    shell({ cards: [card("card-a")] });
    expect(read()).toEqual({
      kind: "card",
      cardId: "card-a",
      lifecycleId: "life-1",
      offerId: "offer-1",
    });
    shell({ records: [{ pastCardId: "card-old" }] });
    expect(read()).toEqual({ kind: "past-card", cardId: "card-old" });
    shell({ records: [{ taskId: "INF-1", view: "activity" }] });
    expect(read()).toEqual({ kind: "task", taskId: "INF-1", tab: "activity" });
    shell({ records: [{ taskId: "INF-1" }] });
    expect(read()).toEqual({ kind: "task", taskId: "INF-1", tab: "info" });
    shell({ records: [{ browserTaskId: "INF-2" }] });
    expect(read()).toEqual({ kind: "task", taskId: "INF-2", tab: "browser" });
    shell({ records: [{ crewmateTaskId: "INF-3" }] });
    expect(read()).toEqual({ kind: "task", taskId: "INF-3", tab: "crewmate" });
    shell({ records: [{ conversation: { text: "hi" } }] });
    expect(read()).toEqual({ kind: "conversation" });
    shell({ cards: [card("card-a")], view: "settings" });
    expect(read()).toEqual({ kind: "nothing" });
  });
});

describe("startFrontReport", () => {
  let clock = 1_000;
  let front = true;
  let touched: number | null = null;
  let changed: () => void = () => {};
  let left: () => void = () => {};
  const page: FrontPage = {
    inFront: () => front,
    here: () => true,
    touchedAt: () => touched,
    follow: (onChange, onLeave) => {
      changed = onChange;
      left = onLeave;
      return () => {};
    },
  };
  const sent: FrontReport[] = [];

  const start = (changes: string[]) =>
    startFrontReport({
      via: "window",
      source: "window-1",
      send: async (report) => {
        sent.push(report);
        return { ok: true };
      },
      home: async () => ({ changes }),
      page,
      now: () => clock,
    });

  beforeEach(() => {
    vi.useFakeTimers();
    clock = 1_000;
    front = true;
    touched = null;
    sent.length = 0;
    shell({ cards: [card("card-a")] });
    usePresence.setState({ away: false, watched: true, read: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    useShellStore.setState(useShellStore.getInitialState());
  });

  it("sends the shown card, then each change, and never the same report twice", async () => {
    const reporter = start(["view-front"]);
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual({
      shows: { kind: "card", cardId: "card-a", lifecycleId: "life-1", offerId: "offer-1" },
      inFront: true,
      here: true,
      touchedAt: null,
      via: "window",
      source: "window-1",
    });

    changed();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toHaveLength(1);

    front = false;
    changed();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent.map((report) => report.inFront)).toEqual([true, false]);

    shell({ cards: [card("card-b")] });
    await vi.advanceTimersByTimeAsync(100);
    expect(sent[2]?.shows).toMatchObject({ kind: "card", cardId: "card-b" });
    reporter.stop();
  });

  it("sends a touch alone at most once in the touch interval", async () => {
    const reporter = start(["view-front"]);
    await vi.advanceTimersByTimeAsync(100);
    touched = 1_100;
    clock += 100;
    changed();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toHaveLength(1);
    clock += TOUCH_REPORT_EVERY_MS;
    await vi.advanceTimersByTimeAsync(TOUCH_REPORT_EVERY_MS);
    expect(sent.map((report) => report.touchedAt)).toEqual([null, 1_100]);
    reporter.stop();
  });

  // The review of 0596c4f: a language change remounts App under a new source, and the old
  // reporter's last word (inFront true) must not outrank the page that replaces it.
  it("says its page is gone when it stops after it reported, and says nothing if it never did", async () => {
    const silent = start(["view-front"]);
    silent.stop();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toEqual([]);

    const reporter = start(["view-front"]);
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toHaveLength(1);
    reporter.stop();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ gone: true, inFront: false, source: sent[0]?.source });
  });

  it("says it is not in front as the page goes", async () => {
    const reporter = start(["view-front"]);
    await vi.advanceTimersByTimeAsync(100);
    left();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map((report) => report.inFront)).toEqual([true, false]);
    reporter.stop();
  });

  it("sends nothing to a home that does not list view-front", async () => {
    const reporter = start(["card-current-update-seen"]);
    await vi.advanceTimersByTimeAsync(100);
    front = false;
    changed();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toEqual([]);
    reporter.stop();
  });

  it("sends a real change at once while a touch waits for its interval", async () => {
    const reporter = start(["view-front"]);
    await vi.advanceTimersByTimeAsync(100);
    touched = 1_100;
    clock += 100;
    changed();
    await vi.advanceTimersByTimeAsync(100);
    shell({ cards: [card("card-b")] });
    await vi.advanceTimersByTimeAsync(100);
    expect(sent.map((report) => report.shows)).toEqual([
      { kind: "card", cardId: "card-a", lifecycleId: "life-1", offerId: "offer-1" },
      { kind: "card", cardId: "card-b", lifecycleId: "life-1", offerId: "offer-1" },
    ]);
    reporter.stop();
  });

  it("on a Mac that controls another, sends only while that Mac is in reach and again at each reconnect", async () => {
    const mac = (contact: string) => ({ role: "view", contact }) as never;
    useShellStore.setState({ thisMac: mac("gone") });
    const reporter = start(["view-front"]);
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toEqual([]);

    useShellStore.setState({ thisMac: mac("in-reach") });
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toHaveLength(1);

    useShellStore.setState({ thisMac: mac("gone") });
    await vi.advanceTimersByTimeAsync(100);
    useShellStore.setState({ thisMac: mac("in-reach") });
    await vi.advanceTimersByTimeAsync(100);
    expect(sent.map((report) => report.shows)).toEqual([sent[0]?.shows, sent[0]?.shows]);
    reporter.stop();
  });

  it("resolves leave once inFront false has been sent", async () => {
    const reporter = start(["view-front"]);
    await vi.advanceTimersByTimeAsync(100);
    await reporter.leave();
    expect(sent.map((report) => report.inFront)).toEqual([true, false]);
    reporter.stop();
  });
});

describe("windowPage.follow", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("hears a card frame's focus notice, as the seen report does, and nothing else posted", () => {
    const heard = new Map<string, (event: unknown) => void>();
    vi.stubGlobal("window", {
      addEventListener: (type: string, listener: (event: unknown) => void) =>
        heard.set(type, listener),
      removeEventListener: (type: string) => heard.delete(type),
    });
    vi.stubGlobal("document", { addEventListener: () => {}, removeEventListener: () => {} });
    const changed = vi.fn();
    const stop = windowPage.follow(changed, () => {});
    heard.get("message")?.({ data: { type: "interaction" } });
    expect(changed).not.toHaveBeenCalled();
    heard.get("message")?.({ data: { type: "focused" } });
    expect(changed).toHaveBeenCalledTimes(1);
    stop();
    expect(heard.has("message")).toBe(false);
  });
});
