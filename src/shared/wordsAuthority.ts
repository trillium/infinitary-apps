import { CAPTAIN_COMMAND, type Through, throughName } from "./through";

/**
 * Words that carry the captain's click (primitives/app-actions.md, "Your
 * words"): what the captain types or dictates to the first mate runs the
 * Settings acts their click runs, once the host has checked the words are
 * theirs and where they came from. Everything here is a typed fact the host
 * holds; the host never reads what the words mean.
 */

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
export function wordsScreenName(screen: WordsScreen, place?: { name: string }): string {
  // i18n-exempt: a name in the record, shown as the record keeps it
  if (screen.kind === "window") return place ? `the window on ${place.name}` : "the window";
  if (screen.kind === "command") return CAPTAIN_COMMAND;
  // i18n-exempt: a name in the record, shown as the record keeps it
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
  /** The computer or phone the words were typed on, when the record kept it; `deviceId` only for a computer that runs a window, `phone` for a phone, which opens nothing itself. */
  place?: { name: string; deviceId?: string; phone?: true };
  /** Where in the host's order of typed messages these words stand, for a readback to be answered by newer words. */
  seq?: number;
  /** When they were typed, for words kept on a card or a task. */
  at?: number;
  /** A card press's button label and card title, which its Activity line names in place of ids. */
  press?: { button: string; card: string };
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
// i18n-exempt: served to the first mate, a model, never shown
export const WORDS_STAY_YOURS: Readonly<Record<string, string>> = {
  "card-close": "A card closes where its own button is pressed; press it with card-press.",
  "ask-first-merge": "A merge waits for its own card's button; press it with card-press.",
  "plugin-consent": "A panel's consent is given on its own card; press its button with card-press.",
  recovery: "A recovery button asks for the person at the computer it is on.",
};

/**
 * Switches whose own words only the captain's screen or command may give: a
 * connected program's words never widen its own ticks or turn the switch on.
 */
export const WORDS_SWITCH_ACTIONS: ReadonlySet<string> = new Set(["words-act-like-clicks"]);

/**
 * The acts on a connected program itself: its ticks, pause, removal and
 * answer page. Words that came through any program never run them, so a
 * program cannot widen, shield or take back its own place by speaking.
 */
export const WORDS_ABOUT_PROGRAMS: ReadonlySet<string> = new Set([
  "connector-pause",
  "connector-allowed",
  "connector-remove",
  "connector-answer-link",
  "connector-zoom",
  "connector-moves",
  "connector-batch",
  "connector-usage",
  "connector-status",
  "connector-accounts",
]);

/**
 * Acts that read back before they run: the host writes the words and an id,
 * and the act runs only on a later call citing a typed message newer than
 * the readback. Each is a hands or yours line marked destructive or permanent.
 */
export const WORDS_DANGER: ReadonlySet<string> = new Set([
  "device-remove",
  "purge",
  "kept-job-forget",
  "home-move",
  "keep-home",
  "tailscale-logout",
  "device-carry-on",
  "recommendation-tool-set",
  "home-move-start-here",
  "web-search-remove",
  "usage-connection-remove",
  "claude-tokens-change",
  "kept-files-remove",
  "allowance-reader-set",
  "allowance-reader-check",
  "connector-remove",
  "update-password-free-off",
  "hooks-change",
  "set-aside-remove",
  "browser-remove",
  "browser-tailscale-certificate",
  "added-turn-on",
]);

/** What a readback says for a line with no card of its own to read from. */
// i18n-exempt: host-written readback, served to the first mate to read out
export const PURGE_SAYS = "This purges your saved task data, and it cannot be undone.";

export function needsReadback(action: string): boolean {
  return WORDS_DANGER.has(action);
}

/** What a readback holds while it waits for the captain's yes. */
export type PendingReadback = {
  action: string;
  /** The value as read back; the act runs only with this exact one. */
  value: string;
  seq: number;
  at: number;
  /** The words the readback was given for, which a press's quoted answers are still checked against. */
  said?: string;
};

/** The host-written readback: what will happen, in the words of the line's own card when it has one. */
export function readbackWords(says: string, opensPlace = false): string {
  // i18n-exempt: host-written readback, served to the first mate to read out
  return opensPlace
    ? `${says} Say yes and I will open the place where you confirm it.`
    : `${says} Say yes to this and I will do it.`;
}

/** What an act on the captain's words does at a call, for the first mate to be told in `app_state`. */
export function wordsReach(
  action: string,
  line: { tier: string; change?: unknown },
): "runs" | "opens" | "stays" {
  if (action in WORDS_STAY_YOURS) return "stays";
  if (line.tier === "hands")
    return WORDS_ARRIVAL_ONLY.has(action) || !line.change ? "opens" : "runs";
  if (line.tier === "yours") return line.change ? "runs" : "stays";
  return "runs";
}

/**
 * Every consent kind a connected program must hold for the captain's words
 * through it to run an act (docs/connector.md, "Consents"): the click's own
 * kinds, all of them, since one grant never opens another.
 */
const WORDS_EXTRA_KINDS: Readonly<Record<string, readonly string[]>> = {
  "update-install": ["install"],
  "home-update-install": ["install"],
  "device-update-app": ["install"],
  "sign-in-cancel": ["account"],
  "custom-connection-check": ["account"],
  "custom-connection-recheck": ["account"],
  "custom-connection-discover": ["account"],
  "custom-connection-cancel": ["account"],
  "forge-sign-in-cancel": ["account"],
  "integration-sign-in-cancel": ["account"],
  "device-sign-in-cancel": ["account"],
  "device-custom-connection-check": ["account"],
  "device-custom-connection-recheck": ["account"],
  "device-custom-connection-discover": ["account"],
  "device-custom-connection-cancel": ["account"],
  "integration-action-rule": ["integration"],
  // An add, update or turn-on of a panel or runbook from elsewhere is the click's install consent (`add-plugin`).
  "listing-add": ["install"],
  "added-update": ["install"],
  "added-turn-on": ["install"],
  "device-update": ["install"],
  "device-sign-in": ["account"],
  "account-sign-in": ["account"],
  "custom-connection": ["account"],
  "decision-key": ["account"],
  "secrets-page": ["secrets"],
};

export function wordsConsentKinds(action: string): string[] {
  // A press reads its consents from the button it presses (`consentKindsOf`), not from the line.
  if (action === "card-press") return [];
  return [
    "app",
    ...(WORDS_DANGER.has(action) ? ["danger"] : []),
    ...(WORDS_EXTRA_KINDS[action] ?? []),
  ];
}

/**
 * Whether words of a connected program carry the click's authority: only
 * when that program holds every consent its click needs, and never for the
 * switch itself.
 */
export function wordsPassOrigin(
  screen: WordsScreen,
  action: string,
  kinds: readonly string[],
  holds: (service: string, kind: string) => boolean,
): { ok: true } | { ok: false; why: string } {
  if (screen.kind !== "connector") return { ok: true };
  if (WORDS_ABOUT_PROGRAMS.has(action))
    return {
      ok: false,
      // i18n-exempt: served to the first mate, a model, never shown
      why: `Words that came through ${wordsScreenName(screen)} never change a connected program's ticks, pause, removal or answer page, its own included; only your screen or command does.`,
    };
  if (WORDS_SWITCH_ACTIONS.has(action))
    return {
      ok: false,
      // i18n-exempt: served to the first mate, a model, never shown
      why: `Words that came through ${wordsScreenName(screen)} never turn on or off the switch that lets words act, or widen what that program may do; only your screen or command does.`,
    };
  const missing = kinds.filter((kind) => !holds(screen.service, kind));
  if (missing.length > 0)
    return {
      ok: false,
      // i18n-exempt: served to the first mate, a model, never shown
      why: `Words that came through ${wordsScreenName(screen)} run only what you ticked for it, and it holds no ${missing.map((kind) => `"${kind}"`).join(" or ")} tick.`,
    };
  return { ok: true };
}
