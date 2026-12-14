/**
 * The times a card can be snoozed to (docs/card-threads.md, "Snooze"): the one
 * place the choices, their clock times and the day's turn are decided, so
 * the keyboard menu, the pointer menu, the terminal and the core agree.
 *
 * Every time is read in the time zone of the screen that asked, because
 * "tonight" is the asker's evening. The day turns at 4:00 AM, so a card
 * snoozed at 1:00 AM to "tomorrow" returns at 8:00 AM that same morning.
 */

export type SnoozeChoice = "hour" | "tonight" | "tomorrow";

export const SNOOZE_CHOICES: readonly SnoozeChoice[] = ["hour", "tonight", "tomorrow"];

const HOUR_MS = 60 * 60 * 1000;
/** Local hour the day turns over; before it, the night still belongs to the day before. */
const DAY_TURNS_AT = 4;
/** Tonight comes back at 9:00 PM and is offered only before 8:00 PM. */
const TONIGHT_AT = 21;
const TONIGHT_OFFERED_BEFORE = 20;
const TOMORROW_AT = 8;
/** The clocks the phone generator copies, so its menu uses these hours and no others. */
export const SNOOZE_CLOCK = {
  hourMs: HOUR_MS,
  dayTurnsAt: DAY_TURNS_AT,
  tonightAt: TONIGHT_AT,
  tonightOfferedBefore: TONIGHT_OFFERED_BEFORE,
  tomorrowAt: TOMORROW_AT,
} as const;
/** A snooze this far out is a typo, not a plan. */
export const SNOOZE_LONGEST_MS = 366 * 24 * HOUR_MS;

export type Wall = { year: number; month: number; day: number; hour: number; minute: number };

/** Whether `zone` names a time zone this runtime knows. */
export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function wallOf(ms: number, zone: string): Wall {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(new Date(ms));
  const at = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return {
    year: at("year"),
    month: at("month"),
    day: at("day"),
    hour: at("hour"),
    minute: at("minute"),
  };
}

/** The instant a wall clock reads in `zone`; a gap in the clock lands just after it. */
export function instantOf(wall: Wall, zone: string): number {
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
  let guess = asUtc;
  // The offset at the guess may differ from the offset at the answer across a
  // clock change, so it is read twice.
  for (let pass = 0; pass < 2; pass++) {
    const read = wallOf(guess, zone);
    const readUtc = Date.UTC(read.year, read.month - 1, read.day, read.hour, read.minute);
    guess += asUtc - readUtc;
  }
  return guess;
}

/** The snooze choices offered at `now`: tonight only while it is still before 8:00 PM. */
export function snoozeOffered(now: number, zone: string): SnoozeChoice[] {
  const { hour } = wallOf(now, zone);
  const tonight = hour >= DAY_TURNS_AT && hour < TONIGHT_OFFERED_BEFORE;
  return SNOOZE_CHOICES.filter((choice) => choice !== "tonight" || tonight);
}

/** When `choice` returns the card, or undefined for tonight when it is not offered. */
export function snoozeAt(choice: SnoozeChoice, now: number, zone: string): number | undefined {
  if (choice === "hour") return now + HOUR_MS;
  if (!snoozeOffered(now, zone).includes(choice)) return undefined;
  const today = wallOf(now, zone);
  if (choice === "tonight") return instantOf({ ...today, hour: TONIGHT_AT, minute: 0 }, zone);
  // The day the clock is in, counting the small hours as the night before.
  const day = wallOf(now - DAY_TURNS_AT * HOUR_MS, zone);
  const next = new Date(Date.UTC(day.year, day.month - 1, day.day + 1));
  return instantOf(
    {
      year: next.getUTCFullYear(),
      month: next.getUTCMonth() + 1,
      day: next.getUTCDate(),
      hour: TOMORROW_AT,
      minute: 0,
    },
    zone,
  );
}

export type SnoozeRequest = { choice: SnoozeChoice; zone: string } | { at: number };

/** The instant a request names, or the words for why it names none. */
export function snoozeTime(
  request: SnoozeRequest,
  now: number,
): { at: number } | { refusal: string } {
  // i18n-exempt: the terminal's answer; the window draws its own catalog words for a refusal
  const refusals = {
    zone: "That time zone is not one this computer knows.",
    tonight: "Tonight is offered only from 4:00 AM until 8:00 PM; choose 1 hour or tomorrow.",
    past: "That time has passed.",
    far: "A card can be snoozed for at most a year.",
  };
  let at: number | undefined;
  if ("at" in request) at = request.at;
  else {
    if (!isTimeZone(request.zone)) return { refusal: refusals.zone };
    at = snoozeAt(request.choice, now, request.zone);
    if (at === undefined) return { refusal: refusals.tonight };
  }
  if (!Number.isFinite(at) || at <= now) return { refusal: refusals.past };
  if (at - now > SNOOZE_LONGEST_MS) return { refusal: refusals.far };
  return { at };
}

/**
 * The terminal's `--until`: `1h`, `tonight`, `tomorrow` or a date-time.
 * A date-time without an offset is read in `zone`, the terminal's own.
 */
export function parseSnoozeUntil(text: string, zone: string): SnoozeRequest | { refusal: string } {
  const word = text.trim().toLowerCase();
  if (word === "1h" || word === "hour") return { choice: "hour", zone };
  if (word === "tonight" || word === "tomorrow") return { choice: word, zone };
  const withOffset = /(?:z|[+-]\d{2}:?\d{2})$/i.test(word);
  const plain = /^(\d{4})-(\d{2})-(\d{2})(?:[t ](\d{2}):(\d{2}))?$/.exec(word);
  if (!withOffset && plain) {
    const [, year, month, day, hour = "09", minute = "00"] = plain;
    const wall = {
      year: Number(year),
      month: Number(month),
      day: Number(day),
      hour: Number(hour),
      minute: Number(minute),
    };
    if (isTimeZone(zone)) return { at: instantOf(wall, zone) };
  }
  const at = withOffset ? Date.parse(text.trim()) : Number.NaN;
  // i18n-exempt: the terminal's answer; the window draws its own catalog words for a refusal
  if (Number.isNaN(at))
    return {
      refusal: "--until takes 1h, tonight, tomorrow or a date and time such as 2026-12-14T09:00.",
    };
  return { at };
}
