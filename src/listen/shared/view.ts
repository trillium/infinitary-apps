/**
 * What Infinitary Listen's main process and its window say to each other
 * (docs/listen.md, "How it is built"). The window never holds a card's
 * body: it reads a card's figures, points and choices through these, and the
 * main process alone speaks to the first mate.
 */

export const LISTEN_CHANNELS = {
  /** Main to window: the link's state and the cards on the stage, in stack order. */
  state: "listen:state",
  /** Window to main: the window is ready for its first state. */
  ready: "listen:ready",
  /** Window to main: one card's spoken points, condensed once and kept. */
  points: "listen:points",
  /** Window to main: one card's figures, with their pictures inlined. */
  figures: "listen:figures",
  /** Window to main: press one of a card's buttons, or a note's own. */
  act: "listen:act",
} as const;

/** Whether the first mate answers: `linked` once welcomed, `waiting` while dialing, `lost` once the door refused the key. */
export type ListenContact = "linked" | "waiting" | "lost";

/** One button a card offers, as Listen reads it out. */
export type ListenChoice = {
  id: string;
  label: string;
  isDefault: boolean;
  /** A button only Infinitary's window presses: it opens a window screen or sets what a service may do. */
  windowOnly: boolean;
};

export type ListenOption = { value: string; label: string; recommended: boolean };

/** One question a card asks, as Listen reads it out. */
export type ListenQuestion = {
  name: string;
  /** Its fieldset's legend, or the label bound to a lone field. */
  legend: string;
  kind: string;
  required: boolean;
  multiple: boolean;
  writeIn: boolean;
  options: ListenOption[];
};

export type ListenCard = {
  id: string;
  title: string;
  /** The offer and lifecycle the press names, so the home judges the card as it was read. */
  version: { offerId?: string; lifecycleId?: string };
  questions: ListenQuestion[];
  choices: ListenChoice[];
  /** A note's own button, Got it or Done; absent on a decision. */
  note?: { label: string; closesTask: boolean };
};

/** The captain's light or dark look; a color theme stays the main app's. */
export type ListenTheme = "dark" | "light";

export type ListenState = {
  contact: ListenContact;
  cards: ListenCard[];
  language: string;
  theme: ListenTheme;
};

/** Where a card's spoken points came from: the model's condensing, or the card's own outline. */
export type ListenPointsSource = "model" | "outline";
export type ListenPoints = { points: string[]; source: ListenPointsSource };

export type ListenFigures = { html: string; count: number };

/** One answer by a question's name, as `windowAnswers` (`src/core/connector/windowAnswers.ts`) takes it. */
export type ListenAnswer = { name: string; values: string[]; written?: string };

/** A press: `note-done` presses a note's own button. */
export type ListenAct = {
  cardId: string;
  version: ListenCard["version"];
  buttonId: string;
  answers: ListenAnswer[];
};
export type ListenActResult = { ok: true } | { refusal: string };

export const NOTE_DONE_BUTTON = "note-done";

/** What the preload hands the window (`window.listen`). */
export type ListenBridge = {
  ready(): void;
  onState(listener: (state: ListenState) => void): void;
  points(cardId: string): Promise<ListenPoints>;
  figures(cardId: string): Promise<ListenFigures>;
  act(press: ListenAct): Promise<ListenActResult>;
};
