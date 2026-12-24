import type { DailyLockState } from "@shared/dailyLock";
import type { WindowRunResult } from "@shared/windowRun";
import { useSyncExternalStore } from "react";
import { appReadExecutor } from "../plugins/reads/appExecutor";

/**
 * The window's one reading of the daily lock (docs/daily-lock.md). A window
 * that never read it shows no cover, and one that lost the first mate's
 * computer keeps its last reading: a fault must not lock the captain out.
 */
let reading: DailyLockState | null = null;
const listeners = new Set<() => void>();
let stopRead: (() => void) | null = null;
let dayStart: ReturnType<typeof setTimeout> | undefined;
let firstReading: (() => void) | null = null;

/** The longest the first paint waits for the first reading. */
const FIRST_READING_MS = 1_000;

function take(next: DailyLockState): void {
  reading = next;
  clearTimeout(dayStart);
  // Read again as the next day starts, whether or not the home's push arrives then.
  dayStart = setTimeout(readAgain, Math.max(1_000, next.nextChangeAt - Date.now()));
  for (const listener of [...listeners]) listener();
  firstReading?.();
}

function readAgain(): void {
  stopRead?.();
  stopRead = appReadExecutor().subscribe(
    "daily-lock.state",
    {},
    {
      onValue: (value) => take(value as DailyLockState),
      onError: () => firstReading?.(),
    },
  );
}

/** Starts reading; resolves at the first answer, so the window opens covered rather than covering a frame later. */
export function followDailyLock(): Promise<void> {
  return new Promise((resolve) => {
    firstReading = () => {
      firstReading = null;
      resolve();
    };
    setTimeout(() => firstReading?.(), FIRST_READING_MS);
    readAgain();
  });
}

export function dailyLocked(): boolean {
  return reading?.locked === true;
}

export function useDailyLock(): DailyLockState | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => reading,
  );
}

/** The captain's press, key or word; the answer opens this window without waiting for the push. */
export async function confirmDailyLock(): Promise<void> {
  take(await window.infinitary.dailyLock.confirm());
}

// i18n-exempt: the answers of a Talon command and a refused window command, read where they print
const WORDS = {
  shows: "The daily lock is showing; confirm today first",
  none: "No daily lock is showing",
  done: "Done",
};
export const DAILY_LOCK_SHOWS = WORDS.shows;

/** The captain's Talon word (`talon/infinitary_lock.talon`), refused in words when nothing is locked. */
export async function confirmDailyLockByWord(): Promise<WindowRunResult> {
  try {
    // Asked afresh: the window's own reading may be behind the first mate's computer.
    if (!(await window.infinitary.dailyLock.get()).locked)
      return { ran: false, message: WORDS.none };
    await confirmDailyLock();
    return { ran: true, message: WORDS.done };
  } catch (error) {
    return {
      ran: false,
      message: String(error instanceof Error ? error.message : error).slice(0, 400),
    };
  }
}
