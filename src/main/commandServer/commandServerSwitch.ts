import type { DailyLockState } from "@shared/dailyLock";
import type { HatsSettings } from "@shared/hats";
import type { InvokeResponse } from "@shared/ipc";
import type { onPush } from "../ipc";
import type { CommandServerSwitch } from "./commandServerDoor";

type Read = <C extends "inf:settings:hats:get" | "inf:daily-lock:get">(
  channel: C,
  args: unknown[],
) => Promise<InvokeResponse<C>>;

/**
 * When Talon's command client is answered: while Cursorless is on, and while
 * the daily lock is, so the captain's word opens the lock with Cursorless off
 * (docs/daily-lock.md).
 */
export function commandServerSwitch(
  dispatch: Read,
  subscribe: typeof onPush,
): CommandServerSwitch {
  let hats = false;
  let lock = false;
  return {
    enabled: async () => {
      // A home without the lock refuses the read; its Cursorless switch still counts.
      [hats, lock] = await Promise.all([
        dispatch("inf:settings:hats:get", []).then((setting) => setting.enabled),
        dispatch("inf:daily-lock:get", []).then(
          (state) => state.on,
          () => false,
        ),
      ]);
      return hats || lock;
    },
    onChange: (listener) =>
      subscribe((channel, payload) => {
        if (channel === "inf:settings:hats") hats = (payload as HatsSettings).enabled;
        else if (channel === "inf:daily-lock:changed") lock = (payload as DailyLockState).on;
        else return;
        listener(hats || lock);
      }),
  };
}
