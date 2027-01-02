import type { PressClass } from "./changePresses";
import type { ViewInvokeChannel } from "./ipc";

/** Drawn over the view its section saves (src/renderer/src/settings/settingSave.ts). */
// i18n-exempt: a closed name for what a press is drawn over, for the table's check, never shown
const SAVED_VIEW = { shows: "at-press", over: "saved view" } as const;
const CHECKED_FIRST = {
  shows: "working",
  // i18n-exempt: a reason the table's check and its readers read, never shown
  why: "The first mate's computer reads what was given before it keeps it",
} as const;
const CREW = {
  shows: "nothing",
  // i18n-exempt: a reason the table's check and its readers read, never shown
  why: "Only the crew sends it, and the window hears the change like any other",
} as const;

/**
 * The fork's own change requests and how a window shows each, spread
 * into `CHANGE_PRESSES` (./changePresses.ts, primitives/predicted-changes.md).
 */
// i18n-exempt: reasons the table's check and its readers read, never shown
export const FORK_CHANGE_PRESSES = {
  // A snoozed card is put aside until its time (docs/card-threads.md, "Snooze").
  "inf:cards:snooze": { shows: "at-press", press: (card) => ({ kind: "putAside", card }) },
  "inf:models:simple-only:set": SAVED_VIEW,
  "inf:models:use-when": CHECKED_FIRST,
  "inf:accounts:use-when": CHECKED_FIRST,
  "inf:accounts:recommendation-tool": CHECKED_FIRST,
  "inf:accounts:use-anyway": {
    shows: "working",
    why: "The first mate's computer reads the account's next reset before it starts the task",
  },
  "inf:accounts:use-anyway-offer:set": SAVED_VIEW,
  "inf:accounts:model-rules:on": SAVED_VIEW,
  "inf:accounts:model-rules:account": CREW,
  "inf:accounts:model-rules:only": CREW,
  "inf:settings:words-act:set": SAVED_VIEW,
  "inf:settings:hold-during-condense:set": SAVED_VIEW,
  "inf:settings:project-map:set": SAVED_VIEW,
  "inf:settings:hats:set": SAVED_VIEW,
  "inf:settings:type-at-cursor:set": SAVED_VIEW,
  "inf:settings:cursorless-cheatsheet-page:set": SAVED_VIEW,
  "inf:settings:cursorless-cheatsheet:set": {
    shows: "nothing",
    why: "An older window's own switch, which nothing in this build draws",
  },
  "inf:settings:cursorless-engine:set": SAVED_VIEW,
  "inf:settings:card-button-words:set": SAVED_VIEW,
  "inf:settings:line-enders:set": SAVED_VIEW,
  "inf:settings:early-reset:set": SAVED_VIEW,
  "inf:settings:retired-direction-wakes:set": SAVED_VIEW,
  "inf:settings:saved-token-first:set": SAVED_VIEW,
  "inf:settings:tool-activity:set": SAVED_VIEW,
  "inf:settings:update-keeps-crew:set": SAVED_VIEW,
  "inf:settings:claude-tokens:change": {
    shows: "working",
    why: "The first mate's computer changes the file's own permissions, which the system may refuse",
  },
  "inf:settings:claude-tokens:mint": {
    shows: "working",
    why: "The service's own page and the first mate's computer say how a sign-in ends",
  },
  "inf:secrets:keep-file": {
    shows: "working",
    why: "The first mate's computer reads the file before it keeps what it holds",
  },
  "inf:integrations:command-crew:set": SAVED_VIEW,
  "inf:connector:account-setup:set": SAVED_VIEW,
  "inf:connector:batch:set": SAVED_VIEW,
  "inf:connector:moves:set": SAVED_VIEW,
  "inf:connector:usage:set": SAVED_VIEW,
  "inf:connector:zoom:set": SAVED_VIEW,
} satisfies { [C in ViewInvokeChannel]?: PressClass<C> };

/**
 * The fork's own change requests whose presses still wait for their answer,
 * read into `NOT_YET_MOVED` (./changePresses.ts,
 * primitives/predicted-changes.md). One leaves this list as it joins
 * `CHANGE_PRESSES`.
 */
export const FORK_NOT_YET_MOVED: readonly ViewInvokeChannel[] = [
  "inf:screens:shown",
  "inf:daily-lock:confirm",
  "inf:daily-lock:set",
  "inf:connector:account-setup",
  "inf:command:op",
  "inf:tool-activity:ran",
  "inf:project-stages:change",
  "inf:connector:pause",
  "inf:connector:allowed",
  "inf:connector:remove",
  "inf:connector:answer-link",
  "inf:log-links:change",
  "inf:task:fast-path",
  "inf:voice-service:set",
];
