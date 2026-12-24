import { create } from "zustand";
import {
  applyEvent,
  cycleSpeed,
  finishedLine,
  IDLE_READING,
  moveReading,
  pauseReading,
  playReading,
  type Reading,
  type ReadingEvent,
  type ReadingStep,
  startReading,
} from "./cardReading";
import { stopAnyCardSound, useCardSound } from "./playingSound";

/**
 * What speaks one line at a time: the Mac's own system voices through the Web Speech API. Another voice a person
 * picks later goes behind this; the reading rules in `cardReading.ts` never change for it.
 */
export type CardSpeech = {
  /**
   * Speaks `line` in `language` at `rate`, replacing anything now speaking, and calls `done` once when it has been
   * spoken whole. A line stopped or replaced may still call it; the reader lets that go by its turn.
   */
  speak(line: string, language: string, rate: number, done: () => void): void;
  /** Stops what speaks. */
  halt(): void;
  /** Gets ready to speak, before the first line is asked for. */
  prepare(): void;
};

/**
 * The system's voices, read at each line so a journey can stand in for `speechSynthesis` at that boundary. The
 * voice is the engine's own pick for the language: the system's default voice when it speaks it.
 *
 * Chromium on a Mac lists its voices twice: first a provisional list, alphabetical with its first voice (a novelty
 * voice, Albert) marked default, then, about a second later, the system's own default first. A line spoken before
 * the second list is spoken in the provisional voice, so `prepare` asks for the list as soon as the shown card's
 * body has drawn, well before a press (`cardBodyDrawn`).
 */
const systemSpeech: CardSpeech = {
  speak(line, language, rate, done) {
    const engine = globalThis.speechSynthesis;
    if (!engine) return;
    engine.cancel();
    const utterance = new SpeechSynthesisUtterance(line);
    if (language) utterance.lang = language;
    utterance.rate = rate;
    let called = false;
    const end = () => {
      if (called) return;
      called = true;
      done();
    };
    utterance.onend = end;
    // A line the engine cannot say is passed over rather than holding the reading on it.
    utterance.onerror = (event) => {
      if (event.error !== "canceled" && event.error !== "interrupted") end();
    };
    engine.speak(utterance);
  },
  halt() {
    globalThis.speechSynthesis?.cancel();
  },
  prepare() {
    globalThis.speechSynthesis?.getVoices();
  },
};

/** The voice the reader speaks with. */
const speech: CardSpeech = systemSpeech;

/** The one reading in the window: where it stands, whose body its lines came from, and the card's language. */
export const useCardReading = create<{
  reading: Reading;
  /** Whether the lines are the card's body, which a click on a body line names (`jumpToBodyLine`). */
  body: boolean;
  language: string;
}>(() => ({ reading: IDLE_READING, body: false, language: "" }));

/** A new one for each line spoken or stop, so a line that ends late after a stop, pause or jump is let go. */
let turn = 0;

function perform(step: ReadingStep): void {
  const before = useCardReading.getState().reading;
  if (step.reading !== before) useCardReading.setState({ reading: step.reading });
  const { effect, reading } = step;
  if (effect === "none") return;
  turn += 1;
  if (effect === "halt") {
    speech.halt();
    if (reading.phase === "idle") useCardReading.setState({ body: false });
    return;
  }
  const line = effect.speak;
  const mine = turn;
  const text = reading.lines[line];
  if (text === undefined) return;
  speech.speak(text, useCardReading.getState().language, reading.speed, () => {
    if (mine !== turn) return;
    perform(finishedLine(useCardReading.getState().reading, line));
  });
}

/**
 * Reads `lines` as `card`'s, from the first, in place of any reading and any clip. `body` says they are the card's
 * body lines after its title, so a click on a body line jumps there; `language` is the card's, a BCP 47 tag.
 */
export function startCardReading(
  card: string,
  lines: readonly string[],
  options: { body: boolean; language: string; enabled: boolean },
): void {
  if (!options.enabled || lines.length === 0) return;
  stopAnyCardSound();
  useCardReading.setState({ body: options.body, language: options.language });
  perform(startReading(useCardReading.getState().reading, card, lines, true));
}

/** Has the voices ready before a card's first reading (`CardSpeech.prepare`). */
export function prepareCardSpeech(): void {
  speech.prepare();
}

export function cardReadingEvent(event: ReadingEvent): void {
  perform(applyEvent(useCardReading.getState().reading, event));
}

export function stopCardReading(): void {
  cardReadingEvent({ kind: "stop" });
}

export function toggleCardReading(): void {
  const reading = useCardReading.getState().reading;
  perform(reading.phase === "paused" ? playReading(reading) : pauseReading(reading));
}

export function stepCardReading(by: 1 | -1): void {
  const reading = useCardReading.getState().reading;
  perform(moveReading(reading, reading.index + by));
}

export function cycleCardReadingSpeed(): void {
  perform(cycleSpeed(useCardReading.getState().reading));
}

/** A click on body line `line` of `card`, counted from 0: the reading jumps there, past the title. */
export function jumpToBodyLine(card: string, line: number): void {
  const { reading, body } = useCardReading.getState();
  if (!body || reading.card !== card) return;
  perform(moveReading(reading, 1 + line));
}

export function isReadingCard(card: string): boolean {
  const { reading } = useCardReading.getState();
  return reading.phase !== "idle" && reading.card === card;
}

// One sound at a time (docs/card-authoring.md, "Sound clips"): a clip pressed, or a recording with sound playing,
// stops the reading, as the reading stops a clip when it starts.
useCardSound.subscribe((state, previous) => {
  const clip = state.sound !== null && state.sound.press !== previous.sound?.press;
  if (clip || (state.demo && !previous.demo)) cardReadingEvent({ kind: "clip-started" });
});
