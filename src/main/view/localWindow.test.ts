import { LOCAL_CLIENT } from "@core/connection/connectionTypes";
import { HomeLink, type HomeLinkOptions } from "@core/devices/homeLink";
import type { CallLive } from "@shared/liveVoice";
import { WINDOW_ASK_LIVE } from "@shared/windowAsks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsHere } from "../callsHere";
import { LocalWindow } from "./localWindow";

afterEach(() => {
  vi.useRealTimers();
});

// INF-4680's window-first cut, "notice the first mate at once": the window waited up to a
// second after its first mate's door opened, because it dialed only once a second after its
// first three tries.
describe("the window on its first mate's own computer while the first mate starts", () => {
  it("dials the door again within a tenth of a second wherever in the start it opens", async () => {
    vi.useFakeTimers();
    const dials: number[] = [];
    const window = new LocalWindow({
      door: "/no/door/yet",
      broadcast: () => {},
      link: (options) =>
        new HomeLink({
          ...options,
          dial: async () => {
            dials.push(Date.now());
            throw new Error("The first mate on this computer is not open.");
          },
        }),
    });
    const startedAt = Date.now();
    try {
      // The door opens anywhere in a first mate's start of several seconds.
      for (const opensAt of [400, 1_300, 2_950, 4_700, 8_000]) {
        await vi.advanceTimersByTimeAsync(startedAt + opensAt - Date.now());
        await vi.advanceTimersByTimeAsync(100);
        expect(
          dials.some((at) => at > startedAt + opensAt && at <= startedAt + opensAt + 100),
        ).toBe(true);
      }
    } finally {
      window.close();
    }
  });
});

// The approved plan for moving the window by voice: this window answers the
// first mate's ask for a window command from the shell page, and says so in
// plain words when no page is there to ask.
describe("the window command the first mate asks of this computer's window", () => {
  const ask = (id: string, channel: string, args: unknown[]) => ({
    id,
    deviceId: LOCAL_CLIENT,
    channel,
    args,
  });

  it("answers a run with what the page answered, and a list and an open the same way", async () => {
    const answers: unknown[][] = [];
    let onLive: ((channel: string, payload: unknown) => void) | undefined;
    const asked: unknown[] = [];
    const window = new LocalWindow({
      door: "/no/door",
      broadcast: () => {},
      windowRuns: async (page) => {
        asked.push(page);
        return page.kind === "list" ? { commands: [] } : { ran: true, message: "ran" };
      },
      link: (options) => {
        onLive = options.onLive;
        return {
          start: () => {},
          close: () => {},
          invoke: async (channel: string, args: unknown[]) => {
            answers.push([channel, ...args]);
            return { ok: true };
          },
          state: () => ({ contact: "in-reach" }),
        } as never;
      },
    });
    try {
      onLive?.(WINDOW_ASK_LIVE, ask("one", "inf:window:run", ["settings.open"]));
      onLive?.(WINDOW_ASK_LIVE, ask("two", "inf:window:commands", []));
      onLive?.(WINDOW_ASK_LIVE, ask("three", "inf:window:run", ["settings.open", true]));
      const opens = { kind: "open", target: "subscriptions", addAccount: "anthropic" };
      onLive?.(WINDOW_ASK_LIVE, ask("four", "inf:window:open", [null]));
      onLive?.(WINDOW_ASK_LIVE, ask("five", "inf:window:open", [opens]));
      await vi.waitFor(() => expect(answers).toHaveLength(5));
      expect(asked).toEqual([
        { kind: "run", command: "settings.open" },
        { kind: "list" },
        { kind: "run", command: "settings.open", front: true },
        { kind: "open" },
        { kind: "open", effect: opens },
      ]);
      expect(answers).toEqual([
        ["inf:view:answer", "one", { ok: true, result: { ran: true, message: "ran" } }],
        ["inf:view:answer", "two", { ok: true, result: { commands: [] } }],
        ["inf:view:answer", "three", { ok: true, result: { ran: true, message: "ran" } }],
        ["inf:view:answer", "four", { ok: true, result: { ran: true, message: "ran" } }],
        ["inf:view:answer", "five", { ok: true, result: { ran: true, message: "ran" } }],
      ]);
    } finally {
      window.close();
    }
  });

  it("says no page is open when this window has none to ask", async () => {
    const answers: unknown[][] = [];
    let onLive: ((channel: string, payload: unknown) => void) | undefined;
    const window = new LocalWindow({
      door: "/no/door",
      broadcast: () => {},
      link: (options) => {
        onLive = options.onLive;
        return {
          start: () => {},
          close: () => {},
          invoke: async (channel: string, args: unknown[]) => {
            answers.push([channel, ...args]);
            return { ok: true };
          },
          state: () => ({ contact: "in-reach" }),
        } as never;
      },
    });
    try {
      onLive?.(WINDOW_ASK_LIVE, ask("one", "inf:window:run", ["settings.open"]));
      await vi.waitFor(() => expect(answers).toHaveLength(1));
      expect(answers[0]?.[2]).toMatchObject({ ok: false });
    } finally {
      window.close();
    }
  });
});

// docs/live-voice.md, "A call": a window ends its own call when its connection to the first mate
// closes, since the first mate's word of that end has no connection left to come by.
describe("a call in the window on its first mate's own computer", () => {
  const live: CallLive = { kind: "state", callId: "call-1", state: "live" };
  const ended: CallLive = {
    kind: "state",
    callId: "call-1",
    state: "ended",
    ended: "listener-gone",
  };

  function windowWithCall() {
    const heard: unknown[] = [];
    let link: HomeLinkOptions | undefined;
    const window = new LocalWindow({
      door: "/no/door/yet",
      broadcast: (channel, payload) => {
        if (channel === "inf:call:live") heard.push(payload);
      },
      link: (options) => {
        link = options;
        return new HomeLink({ ...options, dial: () => new Promise(() => {}) });
      },
    });
    if (!link) throw new Error("The window opened no link");
    link.onLive?.("inf:call:live", live);
    return { window, link, heard };
  }

  it("ends the call and withdraws the microphone when its connection drops", () => {
    const { window, link, heard } = windowWithCall();
    try {
      expect(callsHere.live).toBe(true);
      link.onDropped?.();
      expect(heard).toEqual([live, ended]);
      expect(callsHere.live).toBe(false);
    } finally {
      window.close();
    }
    expect(heard).toEqual([live, ended]);
  });

  it("ends the call and withdraws the microphone when the window closes", () => {
    const { window, heard } = windowWithCall();
    window.close();
    expect(heard).toEqual([live, ended]);
    expect(callsHere.live).toBe(false);
  });
});
