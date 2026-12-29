import type { DailyLockState } from "@shared/dailyLock";
import type { HatsSettings } from "@shared/hats";
import type { CommandServerSwitch } from "./commandServerDoor";

/** The home's core, asked as a method: its dispatch reads its own state. */
type Home = {
  dispatch(channel: "inf:settings:hats:get", args: []): Promise<HatsSettings>;
  dispatch(channel: "inf:settings:card-button-words:get", args: []): Promise<{ enabled: boolean }>;
  dispatch(channel: "inf:daily-lock:get", args: []): Promise<DailyLockState>;
};
type OnPush = (listener: (channel: string, payload: unknown) => void) => () => void;

/**
 * The Talon door is open while the Cursorless switch, the card button words
 * switch or the daily lock is on, so the captain's word opens the lock with
 * Cursorless off (docs/daily-lock.md).
 */
export function talonDoorSwitch(home: Home, onPush: OnPush): CommandServerSwitch {
  const enabled = async () => {
    // A rejected hats read is an app still starting, which the door asks again.
    const hats = await home.dispatch("inf:settings:hats:get", []);
    // A first mate without the card button words row or the lock rejects these for good.
    const [words, lock] = await Promise.all([
      home.dispatch("inf:settings:card-button-words:get", []).then(
        (row) => row.enabled,
        () => false,
      ),
      home.dispatch("inf:daily-lock:get", []).then(
        (state) => state.on,
        () => false,
      ),
    ]);
    return hats.enabled || words || lock;
  };
  return {
    enabled,
    onChange: (listener) =>
      onPush((channel) => {
        if (
          channel === "inf:settings:hats" ||
          channel === "inf:settings:card-button-words" ||
          channel === "inf:daily-lock:changed"
        )
          void enabled().then(listener, () => {});
      }),
  };
}
