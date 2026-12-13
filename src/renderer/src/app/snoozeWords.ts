import { formatDateTime, formatTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";

/** "Snoozed until 9:00 PM", or with the weekday or date when it is not today. */
export function snoozedUntilWords(until: number, now = Date.now()): string {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  const today = until < day.getTime() + 24 * 3_600_000;
  const week = until < day.getTime() + 6 * 24 * 3_600_000;
  const when = today
    ? formatTime(until, { hour: "numeric", minute: "2-digit" })
    : formatDateTime(
        until,
        week
          ? { weekday: "short", hour: "numeric", minute: "2-digit" }
          : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
      );
  return m.uiCardSnoozedUntil({ when });
}
