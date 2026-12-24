import { z } from "zod";
import { instantOf, type Wall, wallOf } from "./cardSnooze";
import { servedDateTime } from "./i18n/format";

/**
 * The daily lock (docs/daily-lock.md): every screen waits behind a cover until
 * the captain confirms today's money visualization.
 */

/** The local hour a new day starts: a session past midnight stays open, and the lock is back before the morning's work. */
export const DAILY_LOCK_START_HOUR = 4;

/** The command Talon's command client sends for the captain's spoken word (`talon/infinitary_lock.talon`). */
export const CONFIRM_DAILY_LOCK_COMMAND = "infinitary.confirmDailyLock";

// i18n-exempt: the answers of a Talon command and a refused window command, read where they print
export const DAILY_LOCK_ANSWERS = {
  shows: "The daily lock is showing; confirm today first",
  none: "No daily lock is showing",
  done: "Done",
};

export const dailyLockStateSchema = z.object({
  /** The Settings, General switch. */
  on: z.boolean(),
  /** Whether a surface shows the cover now. */
  locked: z.boolean(),
  /** Whether `day` is confirmed, whatever the switch says. */
  confirmed: z.boolean(),
  /** The day now counted, `YYYY-MM-DD` in the first mate's computer's time zone. */
  day: z.string(),
  /** When the next day starts, in milliseconds since the epoch: each surface reads again then. */
  nextChangeAt: z.number(),
});
export type DailyLockState = z.infer<typeof dailyLockStateSchema>;

/** The calendar date `days` after the one the wall clock shows, as `YYYY-MM-DD`. */
function dateAfter(wall: Wall, days: number): string {
  return new Date(Date.UTC(wall.year, wall.month - 1, wall.day + days)).toISOString().slice(0, 10);
}

/**
 * The day `at` belongs to: the calendar date in `zone`, or the one before it
 * until the start hour. Read off the wall clock, never by subtracting hours,
 * so a daylight saving night starts its day at the same hour as any other.
 */
export function lockDay(at: number, zone: string): string {
  const wall = wallOf(at, zone);
  return dateAfter(wall, wall.hour < DAILY_LOCK_START_HOUR ? -1 : 0);
}

/** The instant the day after `at`'s day starts. */
export function nextDayStart(at: number, zone: string): number {
  const wall = wallOf(at, zone);
  const next = new Date(
    Date.UTC(wall.year, wall.month - 1, wall.day + (wall.hour < DAILY_LOCK_START_HOUR ? 0 : 1)),
  );
  return instantOf(
    {
      year: next.getUTCFullYear(),
      month: next.getUTCMonth() + 1,
      day: next.getUTCDate(),
      hour: DAILY_LOCK_START_HOUR,
      minute: 0,
    },
    zone,
  );
}

/** A lock day as the Activity line names it, such as `Thu, Dec 24`. */
export function lockDayName(day: string): string {
  return servedDateTime(new Date(`${day}T12:00:00Z`), {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}
