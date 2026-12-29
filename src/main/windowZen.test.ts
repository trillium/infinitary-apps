import { DEFAULT_SHELL_PREFERENCES, type ShellPreferences } from "@shared/preferences";
import { describe, expect, it, vi } from "vitest";
import { followWindowZen, type ZenDoor, type ZenWindow, zenWanted } from "./windowZen";

/** FORK-905's approved plan: Zen takes the whole screen, and leaving it the system's way leaves Zen. */

type Look = ShellPreferences["appearance"];
const look = (fields: Partial<Look> = {}): ShellPreferences => ({
  ...DEFAULT_SHELL_PREFERENCES,
  appearance: { theme: "light", washStrength: 37, ...fields },
});

/** A window that is in full screen only as it was last told, raising the events a real one does. */
function windowStandIn(simple: boolean) {
  const listeners = new Map<string, Array<() => void>>();
  let full = false;
  const emit = (event: string) => {
    for (const listener of listeners.get(event) ?? []) listener();
  };
  const set = (on: boolean) => {
    full = on;
    // A Mac's simple full screen raises no event; the other systems' do, after the change.
    if (!simple) emit(on ? "enter-full-screen" : "leave-full-screen");
  };
  const win = {
    setSimpleFullScreen: vi.fn(set),
    setFullScreen: vi.fn(set),
    isSimpleFullScreen: () => full,
    isFullScreen: () => full,
    isDestroyed: () => false,
    on: (event: string, listener: () => void) => {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    },
    once: (event: string, listener: () => void) => {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    },
  } as unknown as ZenWindow & {
    setSimpleFullScreen: ReturnType<typeof vi.fn>;
    setFullScreen: ReturnType<typeof vi.fn>;
  };
  return {
    win,
    emit,
    /** The system takes the window out of full screen: the key, the button or a swipe. */
    systemLeaves: () => set(false),
  };
}

/** A door that holds the saved look, tells a change to its follower and records each write. */
function doorStandIn(first: ShellPreferences) {
  let preferences = first;
  const followers = new Set<(value: ShellPreferences) => void>();
  const writes: Look[] = [];
  const set = (next: ShellPreferences) => {
    preferences = next;
    for (const follower of followers) follower(next);
  };
  const door: ZenDoor = {
    preferences: {
      get: () => preferences,
      subscribe: (listener) => {
        followers.add(listener);
        return () => followers.delete(listener);
      },
    },
    dispatch: vi.fn(async (_channel, args) => {
      const appearance = args[0] as Look;
      writes.push(appearance);
      set({ ...preferences, appearance });
      return appearance;
    }),
  };
  return { door, writes, set };
}

describe("Zen mode's whole screen", () => {
  it("is wanted only while it is offered and this window was left in it", () => {
    expect(zenWanted(look())).toBe(false);
    expect(zenWanted(look({ zen: true }))).toBe(true);
    expect(zenWanted(look({ zen: true, zenOffered: true }))).toBe(true);
    expect(zenWanted(look({ zen: true, zenOffered: false }))).toBe(false);
  });

  it("takes a Mac's simple full screen, which stays on the current desktop, and gives it back", () => {
    const { win } = windowStandIn(true);
    const { door, set } = doorStandIn(look());
    followWindowZen(win, door, "darwin");
    expect(win.setSimpleFullScreen).not.toHaveBeenCalled();
    set(look({ zen: true }));
    expect(win.setSimpleFullScreen).toHaveBeenCalledExactlyOnceWith(true);
    expect(win.setFullScreen).not.toHaveBeenCalled();
    set(look({ zen: true, washStrength: 10 }));
    expect(win.setSimpleFullScreen).toHaveBeenCalledOnce();
    set(look());
    expect(win.setSimpleFullScreen).toHaveBeenLastCalledWith(false);
  });

  it("takes the system's full screen on Linux and Windows", () => {
    for (const platform of ["linux", "win32"] as const) {
      const { win } = windowStandIn(false);
      const { door, set } = doorStandIn(look());
      followWindowZen(win, door, platform);
      set(look({ zen: true }));
      expect(win.setFullScreen).toHaveBeenCalledExactlyOnceWith(true);
      expect(win.setSimpleFullScreen).not.toHaveBeenCalled();
    }
  });

  it("opens in full screen when the window was left in Zen", () => {
    const { win } = windowStandIn(true);
    followWindowZen(win, doorStandIn(look({ zen: true })).door, "darwin");
    expect(win.setSimpleFullScreen).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("leaves full screen at once when the switch goes off", () => {
    const { win } = windowStandIn(true);
    const { door, set } = doorStandIn(look({ zen: true }));
    followWindowZen(win, door, "darwin");
    set(look({ zen: true, zenOffered: false }));
    expect(win.setSimpleFullScreen).toHaveBeenLastCalledWith(false);
  });

  it("leaves Zen and saves it when the system takes the window out of full screen", () => {
    const { win, systemLeaves } = windowStandIn(false);
    const { door, writes } = doorStandIn(look({ zen: true }));
    followWindowZen(win, door, "linux");
    systemLeaves();
    expect(writes).toEqual([{ theme: "light", washStrength: 37, zen: false }]);
    // The saved look then says off, so the window stays out and does not go back in.
    expect(win.setFullScreen).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("does not take the leave its own request caused for the system's", () => {
    const { win } = windowStandIn(false);
    const { door, writes, set } = doorStandIn(look({ zen: true }));
    followWindowZen(win, door, "win32");
    set(look());
    expect(win.setFullScreen).toHaveBeenLastCalledWith(false);
    expect(writes).toEqual([]);
  });

  it("keeps a refused save from stopping the window", async () => {
    const { win, systemLeaves } = windowStandIn(false);
    const { door } = doorStandIn(look({ zen: true }));
    vi.mocked(door.dispatch).mockRejectedValueOnce(new Error("starting"));
    followWindowZen(win, door, "linux");
    expect(() => systemLeaves()).not.toThrow();
    await Promise.resolve();
  });
});
