import { CAPTAIN_COMMAND, type Through, throughName } from "./through";

/**
 * Words that carry the captain's click (primitives/app-actions.md, "Your
 * words"): what the captain types or dictates to the first mate runs the
 * Settings acts their click runs, once the host has checked the words are
 * theirs and where they came from. Everything here is a typed fact the host
 * holds; the host never reads what the words mean.
 */

/** The switch (Settings → General, "Your words act like your clicks"): on unless the captain turned it off. */
export const WORDS_ACT_LIKE_CLICKS_DEFAULT = true;

/** Where the words came from, as the host checked it: the captain's own screen, command or a connected program. */
export type WordsScreen =
  | { kind: "window" }
  | { kind: "command" }
  | { kind: "connector"; service: string };

export function wordsScreenOf(through: Through | undefined): WordsScreen {
  if (through === undefined) return { kind: "window" };
  if (through === "command") return { kind: "command" };
  return { kind: "connector", service: throughName(through) };
}

/** The screen or program as the record says it, such as "the window", "infinitary-axi" or "connector zapier". */
export function wordsScreenName(screen: WordsScreen): string {
  if (screen.kind === "window") return "the window";
  if (screen.kind === "command") return CAPTAIN_COMMAND;
  return `connector ${screen.service}`;
}

/**
 * The words a passing citation carries into an act. The first mate cannot
 * write this: the host builds it from the cited message and its mark.
 */
export type WordsPassed = {
  /** The captain's exact words, verbatim, kept on the record. */
  words: string;
  /** What the first mate cited: turn, a card's id, crewmate-tab or standing. */
  from: string;
  /** The ask's id, when the cited words are a message of the captain's. */
  askId?: string;
  screen: WordsScreen;
  /** Where in the host's order of typed messages these words stand, for a readback to be answered by newer words. */
  seq?: number;
  /** When they were typed, for words kept on a card or a task. */
  at?: number;
  /** The value that puts the act back, as the line works it out before the act runs; null when words cannot take it back. */
  reverse?: Record<string, unknown> | null;
};

/**
 * Acts whose words open the place and run nothing: a sign-in, a key, a
 * secret or a joining link. The first mate never holds the value, so the act
 * is the arrival of its card, which opens the provider's page or the exact
 * field, focused, and the link shows only in Settings → Devices.
 */
export const WORDS_ARRIVAL_ONLY: ReadonlySet<string> = new Set([
  "device-invite",
  "device-sign-in",
  "device-forge-sign-in",
  "account-sign-in",
  "custom-connection",
  "decision-key",
  "integration-add",
  "integration-key",
  "secrets-page",
]);

/**
 * Acts that stay the captain's even on their words, each with the reason a
 * person reads: the host holds no way to do them from a message.
 */
export const WORDS_STAY_YOURS: Readonly<Record<string, string>> = {
  "plugin-consent": "A panel's consent is given on its own card, where its button is pressed.",
  recovery: "A recovery button asks for the person at the computer it is on.",
};

/**
 * Switches whose own words only the captain's screen or command may give: a
 * connected program's words never widen its own ticks or turn the switch on.
 */
export const WORDS_SWITCH_ACTIONS: ReadonlySet<string> = new Set(["words-act-like-clicks"]);

/**
 * Acts that read back before they run, with why: the host writes the
 * words and an id, and the act runs only on a later call citing a typed
 * message newer than the readback. Marked destructive or permanent.
 */
export const WORDS_DANGER: Readonly<Record<string, "destructive" | "permanent">> = {
  "device-remove": "destructive",
  purge: "destructive",
  "kept-job-forget": "destructive",
  "kept-job-remove": "destructive",
  "home-move": "permanent",
  "keep-home": "permanent",
};

/** Which acts read back: the answer to the readback question. `none` and `every` are the other picks. */
export type ReadbackMode = "none" | "permanent" | "every";
export const READBACK_MODE: ReadbackMode = "permanent";

export function needsReadback(action: string, mode: ReadbackMode = READBACK_MODE): boolean {
  if (mode === "none") return false;
  if (mode === "every") return true;
  return Object.hasOwn(WORDS_DANGER, action);
}

/** What a readback holds while it waits for the captain's yes. */
export type PendingReadback = {
  id: string;
  action: string;
  /** The value as read back; the act runs only with this exact one. */
  value: string;
  seq: number;
  at: number;
};

/** The host-written readback words: what will run, in the first mate's own catalog words. */
export function readbackWords(line: string, value: unknown): string {
  return `Before this runs, say yes to it: ${line} Value: ${JSON.stringify(value)}.`;
}

/**
 * Whether words of a connected program carry the click's authority: only for
 * a consent kind that program holds (docs/connector.md, "Consents"), and
 * never for the switch itself or for an act of the `connector` kind.
 */
export function wordsPassOrigin(
  screen: WordsScreen,
  action: string,
  kind: string,
  holds: (service: string, kind: string) => boolean,
): { ok: true } | { ok: false; why: string } {
  if (screen.kind !== "connector") return { ok: true };
  if (WORDS_SWITCH_ACTIONS.has(action))
    return {
      ok: false,
      why: `Words that came through ${wordsScreenName(screen)} never turn on or off the switch that lets words act, or widen what that program may do; only your screen or command does.`,
    };
  if (kind === "connector")
    return {
      ok: false,
      why: `${wordsScreenName(screen)} holds no say over what programs may do; only your screen or command does.`,
    };
  if (!holds(screen.service, kind))
    return {
      ok: false,
      why: `Words that came through ${wordsScreenName(screen)} run only what you ticked for it, and it holds no "${kind}" tick.`,
    };
  return { ok: true };
}

/** The consent kind a Settings act belongs to in a connected program's ticks. */
export function wordsConsentKind(action: string): "app" | "danger" {
  return Object.hasOwn(WORDS_DANGER, action) ? "danger" : "app";
}
