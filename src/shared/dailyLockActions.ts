import { z } from "zod";
import type { ActionLine } from "./actions";
import { type DailyLockState, lockDayName } from "./dailyLock";

export const dailyLockLines = {
  // docs/daily-lock.md: the lock every screen shows until today is confirmed, on by default.
  "daily-lock": {
    area: "general",
    tier: "asked",
    change: "inf:daily-lock:set",
    current: "inf:daily-lock:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off the daily lock, which covers every Infinitary window, the web view and the iPhone until the captain confirms that day's money visualization (Settings → General, Lock until today's money visualization). On by default.",
    toRequest: (v) => [v.on],
    reverse: (_v, before) => (typeof before.on === "boolean" ? { on: before.on } : null),
    readValue: (c) => ({ on: (c as DailyLockState).on }),
    // i18n-exempt: activity trail line, fork-only
    done: (v) => `daily lock ${v.on ? "on" : "off"}`,
  },
  // The captain's confirmation opens every screen: their press, or their own cited words.
  "daily-lock-confirm": {
    area: "general",
    tier: "yours",
    change: "inf:daily-lock:confirm",
    current: "inf:daily-lock:get",
    value: z.strictObject({}),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Confirm the captain did today's money visualization, which opens the daily lock on every screen. Only when the captain says they did it: cite their words. Never on your own.",
    toRequest: () => [],
    readValue: (c) => {
      const { confirmed, day } = c as DailyLockState;
      return { confirmed, day };
    },
    // i18n-exempt: activity trail line, fork-only
    done: (v) => `Money visualization confirmed for ${lockDayName(v.day as string)}`,
  },
} as const satisfies Record<string, ActionLine>;
