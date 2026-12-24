import { type DailyLockState, lockDay, nextDayStart } from "@shared/dailyLock";
import { localTimeZoneName } from "../prompts/timeZone";
import type { SettingsStore } from "../storage/settingsStore";

type Deps = {
  settings: Pick<
    SettingsStore,
    "getDailyLockOn" | "setDailyLockOn" | "getDailyLockConfirmed" | "setDailyLockConfirmed"
  >;
  now: () => number;
  /** Every change a surface must hear: a confirmation, the switch, a new day. */
  changed: (state: DailyLockState) => void;
  zone?: () => string;
};

/**
 * The daily lock's one writer (docs/daily-lock.md). The first mate's computer
 * keeps today's confirmation, so one press on any screen opens all of them.
 */
export function createDailyLock({ settings, now, changed, zone = localTimeZoneName }: Deps) {
  const state = (): DailyLockState => {
    const at = now();
    const day = lockDay(at, zone());
    const on = settings.getDailyLockOn();
    const confirmed = settings.getDailyLockConfirmed() === day;
    return {
      on,
      locked: on && !confirmed,
      confirmed,
      day,
      nextChangeAt: nextDayStart(at, zone()),
    };
  };
  // Only what was pushed moves this: a screen reading first at 4:00 AM must not keep the others from hearing.
  let pushedDay = lockDay(now(), zone());
  const push = (): DailyLockState => {
    const next = state();
    pushedDay = next.day;
    changed(next);
    return next;
  };
  return {
    get: state,
    /** A second press on the same day writes and pushes nothing. */
    confirm(): DailyLockState {
      const current = state();
      if (current.confirmed) return current;
      settings.setDailyLockConfirmed(current.day);
      return push();
    },
    setOn(on: boolean): DailyLockState {
      settings.setDailyLockOn(on);
      return push();
    },
    /** A new day changes no saved row, so the home looks for one itself, after sleep too. */
    tick(): void {
      if (lockDay(now(), zone()) !== pushedDay) push();
    },
  };
}
