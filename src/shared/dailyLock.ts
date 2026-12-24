import { z } from "zod";

/**
 * The daily lock (docs/daily-lock.md): every screen waits behind a cover until
 * the captain confirms today's money visualization.
 */

/** The local hour a new day starts: a session past midnight stays open, and the lock is back before the morning's work. */
export const DAILY_LOCK_START_HOUR = 4;

/** The command Talon's command client sends for the captain's spoken word (`talon/infinitary_lock.talon`). */
export const CONFIRM_DAILY_LOCK_COMMAND = "infinitary.confirmDailyLock";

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

type Wall = { year: number; month: number; day: number; hour: number; minute: number };

/** What a clock on the wall reads in `zone` at `at`. */
function wallTime(at: number, zone: string): Wall {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(new Date(at));
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
  };
}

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
  const wall = wallTime(at, zone);
  return dateAfter(wall, wall.hour < DAILY_LOCK_START_HOUR ? -1 : 0);
}

/** How far the wall clock in `zone` stands from UTC at `at`, in milliseconds. */
function offsetAt(at: number, zone: string): number {
  const wall = wallTime(at, zone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
  return asUtc - Math.floor(at / 60_000) * 60_000;
}

/** The instant the day after `at`'s day starts. */
export function nextDayStart(at: number, zone: string): number {
  const next = dateAfter(wallTime(at, zone), 0);
  const [year, month, day] = next.split("-").map(Number) as [number, number, number];
  const hours = wallTime(at, zone).hour < DAILY_LOCK_START_HOUR ? 0 : 24;
  const asUtc = Date.UTC(year, month - 1, day, DAILY_LOCK_START_HOUR + hours);
  // The offset is read at the target, not at `at`: the clocks may change in between.
  return asUtc - offsetAt(asUtc - offsetAt(asUtc, zone), zone);
}

/** A lock day as the Activity line names it, such as `Thu, Dec 24`. */
export function lockDayName(day: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(`${day}T12:00:00Z`));
}
