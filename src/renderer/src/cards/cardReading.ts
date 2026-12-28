import * as m from "@shared/i18n/messages.generated";
import type { ReadLine } from "@shared/readAloud";

/**
 * Reading a card aloud (docs/card-authoring.md, "Reading a card aloud"): what is read, in what order, and when a
 * reading starts, pauses and stops. Apart from the speech engine and the window, so unit tests reach it. The phone
 * keeps the same rules in `CardReading.swift`.
 */

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();

/** One of the card's choices as its footer draws it: its words, and whether it is the default. */
export type ReadChoice = { label: string; isDefault: boolean };

/** The title first, the body in drawn order, then the choices in their drawn order naming the default. */
export function cardLines(
  title: string,
  body: readonly ReadLine[],
  choices: readonly ReadChoice[],
): string[] {
  const lines = [squash(title)];
  for (const line of body) {
    const words = squash(line.text);
    if (words) lines.push(line.recommended ? m.cardReadAloudRecommended({ words }) : words);
  }
  const labels = choices
    .map((choice) => ({ label: squash(choice.label), isDefault: choice.isDefault }))
    .filter((choice) => choice.label)
    .map((choice) =>
      choice.isDefault ? m.cardReadAloudDefault({ label: choice.label }) : choice.label,
    );
  if (labels.length > 0) lines.push(m.cardReadAloudChoices(), ...labels);
  return lines.filter(Boolean);
}

/** A card's thread as it shows in place of the body: the title, then who wrote each message and its words. */
export function threadLines(
  title: string,
  messages: readonly { who: string; words: string }[],
): string[] {
  return [
    squash(title),
    ...messages.flatMap((message) => [
      m.cardReadAloudSays({ who: squash(message.who) }),
      squash(message.words),
    ]),
  ].filter(Boolean);
}

export const READING_SPEEDS = [1, 1.25, 1.5, 2] as const;
export type ReadingSpeed = (typeof READING_SPEEDS)[number];

/** What happens to the card or the window that a reading follows. */
export type ReadingEvent =
  | { kind: "stop" }
  | { kind: "answered"; card: string }
  /** The card closed, was put aside or left the front for another card. */
  | { kind: "closed"; card: string }
  | { kind: "clip-started" }
  | { kind: "revised"; card: string }
  | { kind: "switched-off" };

/** What the speech engine does next: say a line, stop, or nothing. */
export type ReadingEffect = { speak: number } | "halt" | "none";

export type Reading = {
  phase: "idle" | "reading" | "paused";
  card: string | null;
  lines: readonly string[];
  index: number;
  speed: ReadingSpeed;
};

export const IDLE_READING: Reading = { phase: "idle", card: null, lines: [], index: 0, speed: 1 };

/** One step of a reading: where it stands now, and what the speech engine does. */
export type ReadingStep = { reading: Reading; effect: ReadingEffect };

const same = (reading: Reading): ReadingStep => ({ reading, effect: "none" });
/** The speed stays for the next reading, as the strip last showed it. */
const ended = (reading: Reading): ReadingStep => ({
  reading: { ...IDLE_READING, speed: reading.speed },
  effect: "halt",
});

/** Starts a card's lines from the first, replacing any reading. Off in Settings, nothing starts. */
export function startReading(
  reading: Reading,
  card: string,
  lines: readonly string[],
  enabled: boolean,
): ReadingStep {
  if (!enabled || lines.length === 0) return same(reading);
  return { reading: { ...reading, phase: "reading", card, lines, index: 0 }, effect: { speak: 0 } };
}

export function pauseReading(reading: Reading): ReadingStep {
  if (reading.phase !== "reading") return same(reading);
  return { reading: { ...reading, phase: "paused" }, effect: "halt" };
}

export function playReading(reading: Reading): ReadingStep {
  if (reading.phase !== "paused") return same(reading);
  return { reading: { ...reading, phase: "reading" }, effect: { speak: reading.index } };
}

/** A line's utterance ended. One for a line already left (after Stop, a jump or a pause) is let go. */
export function finishedLine(reading: Reading, line: number): ReadingStep {
  if (reading.phase !== "reading" || line !== reading.index) return same(reading);
  if (reading.index + 1 < reading.lines.length) {
    const index = reading.index + 1;
    return { reading: { ...reading, index }, effect: { speak: index } };
  }
  return ended(reading);
}

/** Moves to `line`: a line moved to while paused waits for Play, and plays from there. */
export function moveReading(reading: Reading, line: number): ReadingStep {
  if (reading.phase === "idle" || line < 0 || line >= reading.lines.length) return same(reading);
  const next = { ...reading, index: line };
  return { reading: next, effect: reading.phase === "reading" ? { speak: line } : "none" };
}

/** The next speed in the strip's cycle; a new speed is heard from the line now being said. */
export function cycleSpeed(reading: Reading): ReadingStep {
  const at = READING_SPEEDS.indexOf(reading.speed);
  const speed = READING_SPEEDS[(at + 1) % READING_SPEEDS.length] ?? 1;
  return {
    reading: { ...reading, speed },
    effect: reading.phase === "reading" ? { speak: reading.index } : "none",
  };
}

export function applyEvent(reading: Reading, event: ReadingEvent): ReadingStep {
  if (reading.phase === "idle") return same(reading);
  switch (event.kind) {
    case "stop":
    case "clip-started":
    case "switched-off":
      return ended(reading);
    case "answered":
    case "closed":
    case "revised":
      return event.card === reading.card ? ended(reading) : same(reading);
  }
}
